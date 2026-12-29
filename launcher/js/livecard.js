/* ============================================================
   livecard.js: the doorbell, live (2.1). The card of bubble.js with the camera's own stream in it and three buttons:
   Continue, Full Screen, Open the Door.

   Who may ring, and what a door is, is doorbell.js's business: this file is told everything (the camera, the door, the
   words) and only shows it. The same file draws the card over the other apps on Android (android/web/live.html, a
   window of LiveCard.kt), so it needs nothing of the launcher but icons.js, bubble.js and navigation.js.

   The stream is Home Assistant's own, asked with its WebSocket API, the best way first and the next one when nothing
   shows in time:
     1  WebRTC       camera/webrtc/offer: under a second late
     2  HLS          camera/stream: a few seconds late, only where the browser plays it by itself (the TVs do)
     3  MJPEG        /api/camera_proxy_stream: pictures one after the other, no video decoder
     4  pictures     /api/camera_proxy, one a second
   One card at a time (bubble.js), so one stream at a time; it opens when the card comes on the screen and everything
   is closed when the card goes: the link, the stream, the timers.

   The token goes in the WebSocket's first message and nowhere else: pictures and streams have an address signed by
   Home Assistant for a minute. Nothing from here is written in a log.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL = global.APL || {};
    var CAMERA = /^camera\.[a-z0-9_]{1,120}$/, DOOR = /^(lock|script)\.[a-z0-9_]{1,120}$/;
    var STEP = { webrtc: 7000, hls: 12000, mjpeg: 9000 }, ANSWER_MS = 8000, DOOR_MS = 15000;
    var FRESH = 700;                  // a key pressed for something else, as the card came: not an answer to it
    var SURE = 900, ASK_MS = 12000;   // the second question: not answered by the same press, nor left there
    var CSS =
        ".bub.is-live .bub__card{width:640px}" +
        ".bub.is-live .bub__shot{height:344px;position:relative}" +
        ".bub.is-live .bub__line{min-height:104px;padding:14px 30px 12px 22px}" +
        ".bub.is-live .bub__badge{width:68px;height:68px}" +
        ".lcard__view,.lcard__view img,.lcard__view video{position:absolute;left:0;top:0;width:100%;height:100%;display:block}" +
        ".lcard__view img,.lcard__view video{object-fit:cover}" +
        ".lcard__view.is-tall img,.lcard__view.is-tall video{object-fit:contain}" +        // a doorbell that sees from head to toe
        ".lcard__view .lcard__on{opacity:0;transition:opacity .3s ease}.lcard__view .lcard__on.is-there{opacity:1}" +
        ".lcard__tag{position:absolute;left:16px;top:16px;height:36px;padding:0 14px 0 13px;border-radius:18px;background:rgba(0,0,0,.62);color:#fff;font-size:20px;line-height:36px;font-weight:700;white-space:nowrap}" +
        ".lcard__tag i{display:none;width:11px;height:11px;margin-right:9px;border-radius:50%;background:#ff453a;vertical-align:1px}" +
        ".lcard__tag.is-live i{display:inline-block}" +
        ".lcard__foot{display:flex;padding:0 14px 16px}" +
        ".lcard__btn{flex:1 1 auto;height:62px;margin:0 6px;padding:0 14px;border-radius:31px;background:rgba(255,255,255,.14);color:#fff;font-size:23px;line-height:62px;font-weight:700;text-align:center;white-space:nowrap;transition:transform .2s ease,background .2s ease,color .2s ease}" +
        ".theme-light .lcard__btn{background:rgba(0,0,0,.08);color:#1d1d1f}" +
        ".lcard__btn.is-focused,.theme-light .lcard__btn.is-focused{background:#fff;color:#1d1d1f;transform:scale(1.05);box-shadow:0 8px 24px rgba(0,0,0,.3)}" +
        ".theme-light .lcard__btn.is-focused{background:#1d1d1f;color:#fff}" +
        // Full Screen: the picture everywhere, the words and the buttons on its lower edge
        ".bub.is-full.is-alert .bub__card{top:0;right:0;width:100%;height:100vh;border-radius:0;background:#000;color:#fff;box-shadow:none}" +
        ".bub.is-full .bub__shot{position:absolute;left:0;top:0;width:100%;height:100%;margin:0;border-radius:0;background:#000}" +
        ".bub.is-full .lcard__view img,.bub.is-full .lcard__view video{object-fit:contain}" +
        ".bub.is-full .lcard__tag{left:60px;top:54px}" +
        ".bub.is-full .bub__line,.bub.is-full .bub__foot{position:absolute;z-index:1}" +
        ".bub.is-full .bub__line{left:60px;bottom:44px;width:900px;padding:0}" +
        ".bub.is-full .bub__foot{right:54px;bottom:62px}.bub.is-full .lcard__foot{padding:0}" +
        ".bub.is-full .bub__line .bub__text{color:rgba(255,255,255,.8)}" +
        ".bub.is-full .lcard__btn{padding:0 30px;background:rgba(80,80,84,.72);color:#fff}" +
        ".bub.is-full .lcard__btn.is-focused{background:#fff;color:#1d1d1f}" +
        ".lcard__shade{display:none}.bub.is-full .lcard__shade{display:block;position:absolute;left:0;right:0;bottom:0;height:300px;background:linear-gradient(rgba(0,0,0,0),rgba(0,0,0,.78))}";
    var styled = false;

    function el(tag, cls, text) {
        var e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text !== undefined) e.textContent = text;
        return e;
    }

    /* ---------- the link to Home Assistant, for the time of a card ----------
       a: { url, token }. ready() once the token is accepted, lost(why) when there is no link (any more). */
    function link(a, ready, lost) {
        var ws, seq = 0, waits = {}, ears = {}, over = false, late;
        function end(why) {
            if (over) return;
            over = true;
            clearTimeout(late);
            Object.keys(waits).forEach(function (id) { clearTimeout(waits[id].late); });
            waits = {}; ears = {};
            if (ws) try { ws.onmessage = ws.onclose = ws.onerror = null; ws.close(); } catch (e) {}
            if (why) lost(why);
        }
        function send(m) { if (!over && ws.readyState === 1) ws.send(JSON.stringify(m)); }
        /* done(ok, result, error): always called once, unless the card goes first */
        function call(m, done, ms) {
            var id = m.id = ++seq;
            waits[id] = { done: done || function () {}, late: setTimeout(function () { answered(id, false, null, { code: "timeout" }); }, ms || ANSWER_MS) };
            send(m);
            return id;
        }
        function answered(id, ok, result, error) {
            var w = waits[id];
            if (!w) return;
            delete waits[id];
            clearTimeout(w.late);
            w.done(ok, result, error || {});
        }
        function receive(m) {
            if (Array.isArray(m)) { m.forEach(receive); return; }
            if (!m || typeof m !== "object" || over) return;
            if (m.type === "auth_required") send({ type: "auth", access_token: a.token });
            else if (m.type === "auth_invalid") end("refused");
            else if (m.type === "auth_ok") { clearTimeout(late); ready(); }
            else if (m.type === "event" && ears[m.id]) ears[m.id](m.event || {});
            else if (m.type === "result") answered(m.id, m.success === true, m.result, m.error);
        }
        late = setTimeout(function () { end("late"); }, ANSWER_MS);
        try {
            ws = new global.WebSocket(a.url.replace(/^http/i, "ws") + "/api/websocket");
            ws.onmessage = function (e) {
                if (typeof e.data !== "string" || e.data.length > 2e6) return;
                var m = null;
                try { m = JSON.parse(e.data); } catch (x) { return; }
                receive(m);
            };
            ws.onclose = function () { end("closed"); };
            ws.onerror = function () {};
        } catch (e) { setTimeout(function () { end("address"); }, 0); }
        return {
            call: call,
            /* A command that goes on answering: said(event) */
            listen: function (m, said, done) { var id = call(m, function (ok, r, e) { if (!ok) delete ears[id]; if (done) done(ok, r, e); }); ears[id] = said; },
            close: function () { end(""); }
        };
    }

    /* The servers that help the picture through a router, as Home Assistant gives them */
    function servers(r) {
        var list = r && r.configuration && r.configuration.iceServers;
        return (Array.isArray(list) ? list : []).slice(0, 8).map(function (s) {
            var urls = (Array.isArray(s && s.urls) ? s.urls : [s && s.urls]).filter(function (u) { return typeof u === "string" && /^(stun|turn)s?:/i.test(u); });
            return urls.length ? { urls: urls, username: typeof s.username === "string" ? s.username : undefined, credential: typeof s.credential === "string" ? s.credential : undefined } : null;
        }).filter(Boolean);
    }
    function signed(path, start) { return typeof path === "string" && path.indexOf(start) === 0 && path.length < 2000; }

    /* ---------- the picture ----------
       o: { url, camera, link(), said(way): what shows now }. The view keeps the first picture underneath while the
       stream comes, and for as long as it takes. */
    function view(o) {
        var node = el("div", "lcard__view"), still = null, on = null, way = "", over = false, pc = null, timers = [], drop = [], sound = false;
        var W = o.words, tag = el("div", "lcard__tag", ""), dot = el("i"), label = el("span", "", W.connecting);
        tag.appendChild(dot); tag.appendChild(label);
        node.appendChild(tag);

        function after(ms, fn) { var id = setTimeout(function () { if (!over) fn(); }, ms); timers.push(id); return id; }
        function shape(w, h) { if (w && h) node.classList.toggle("is-tall", w / h < 1.2); }
        function tell(what) {
            way = what;
            tag.classList.toggle("is-live", what !== "stills" && what !== "");
            label.textContent = what === "stills" ? W.pictures : what ? W.live : W.connecting;
            if (o.said) o.said(what);
        }
        /* What this way of showing has opened, closed: before the next one, and at the end */
        function clear() {
            timers.forEach(clearTimeout);
            timers = [];
            drop.forEach(function (fn) { try { fn(); } catch (e) {} });
            drop = [];
            on = null;
        }
        function sign(path, done) {
            o.link().call({ type: "auth/sign_path", path: path, expires: 60 }, function (ok, r) {
                if (over) return;
                var p = ok && r && r.path;
                done(signed(p, path.split("?")[0]) ? o.url + p : "");
            });
        }
        /* One picture, under the stream */
        function picture(done) {
            sign("/api/camera_proxy/" + o.camera, function (src) {
                if (!src) { if (done) done(false); return; }
                var img = new Image();
                img.alt = "";
                img.onload = function () {
                    if (over) return;
                    shape(img.naturalWidth, img.naturalHeight);
                    node.insertBefore(img, still ? still.nextSibling : node.firstChild);
                    if (still) node.removeChild(still);
                    still = img;
                    if (done) done(true);
                };
                img.onerror = function () { if (!over && done) done(false); };
                img.src = src;
            });
        }

        function element(kind) {
            var e = el(kind, "lcard__on");
            node.insertBefore(e, tag);
            on = e;
            if (kind === "video") { e.muted = !sound; e.autoplay = true; e.setAttribute("playsinline", ""); }
            drop.push(function () {
                if (kind === "video") { try { e.pause(); } catch (x) {} e.srcObject = null; e.removeAttribute("src"); try { e.load(); } catch (x) {} }
                else e.src = "data:,";                                                    // the only way to close an endless picture
                if (e.parentNode) e.parentNode.removeChild(e);
            });
            return e;
        }
        /* A way that shows nothing in time gives its place to the next */
        function attempt(name, start, next) {
            var done = false;
            function fail() { if (done || over) return; done = true; clear(); next(); }
            clear();
            after(STEP[name], fail);
            start(fail, function (w, h) {
                if (done || over || way === name) return;
                timers.forEach(clearTimeout);                                             // it came in time
                timers = [];
                shape(w, h);
                on.classList.add("is-there");
                tell(name);
            });
        }
        function playing(v, came, fail) {
            v.addEventListener("error", fail);
            v.addEventListener("playing", function () { if (v.videoWidth) came(v.videoWidth, v.videoHeight); });
            v.addEventListener("resize", function () { if (v.videoWidth) came(v.videoWidth, v.videoHeight); });
            v.addEventListener("ended", fail);
        }
        function play(v) {
            var p = v.play && v.play();
            if (p && p.catch) p.catch(function () { if (!over && !v.muted) { v.muted = true; play(v); } });      // sound refused: the picture at least
        }

        function webrtc(fail, came) {
            var L = o.link();
            L.call({ type: "camera/webrtc/get_client_config", entity_id: o.camera }, function (ok, r) {
                if (over) return;
                var session = "", mine = [], theirs = [], answered = false, late = 0, v = element("video"), stream = new global.MediaStream(), p;
                try { p = pc = new global.RTCPeerConnection({ iceServers: ok ? servers(r) : [] }); } catch (e) { fail(); return; }
                drop.push(function () { p.ontrack = p.onicecandidate = p.oniceconnectionstatechange = null; p.close(); if (pc === p) pc = null; });
                playing(v, came, fail);
                p.ontrack = function (e) {
                    stream.addTrack(e.track);
                    if (v.srcObject !== stream) v.srcObject = stream;
                    play(v);
                };
                function give(c) { L.call({ type: "camera/webrtc/candidate", entity_id: o.camera, session_id: session, candidate: c }); }
                p.onicecandidate = function (e) {
                    if (!e.candidate || !e.candidate.candidate) return;
                    var c = { candidate: e.candidate.candidate, sdpMid: e.candidate.sdpMid, sdpMLineIndex: e.candidate.sdpMLineIndex };
                    if (session) give(c); else if (mine.length < 60) mine.push(c);
                };
                p.oniceconnectionstatechange = function () {
                    clearTimeout(late);
                    if (p.iceConnectionState === "failed") fail();
                    else if (p.iceConnectionState === "disconnected") late = after(6000, fail);        // the camera is gone
                };
                function take(c) {
                    if (typeof c === "string") c = { candidate: c, sdpMLineIndex: 0 };
                    if (!c || typeof c.candidate !== "string") return;
                    var q = p.addIceCandidate({ candidate: c.candidate, sdpMid: c.sdpMid, sdpMLineIndex: c.sdpMid == null && c.sdpMLineIndex == null ? 0 : c.sdpMLineIndex });
                    if (q && q.catch) q.catch(function () {});
                }
                if (ok && r && typeof r.dataChannel === "string" && r.dataChannel) p.createDataChannel(r.dataChannel.slice(0, 60));       // Google's cameras ask for it
                p.addTransceiver("audio", { direction: "recvonly" });
                p.addTransceiver("video", { direction: "recvonly" });
                p.createOffer().then(function (offer) { return p.setLocalDescription(offer).then(function () { return offer.sdp; }); }).then(function (sdp) {
                    if (over || pc !== p) return;
                    L.listen({ type: "camera/webrtc/offer", entity_id: o.camera, offer: sdp }, function (ev) {
                        if (over || pc !== p) return;
                        if (ev.type === "session" && typeof ev.session_id === "string") { session = ev.session_id; mine.splice(0).forEach(give); }
                        else if (ev.type === "answer" && typeof ev.answer === "string" && !answered) {
                            answered = true;
                            p.setRemoteDescription({ type: "answer", sdp: ev.answer }).then(function () { theirs.splice(0).forEach(take); answered = "set"; }).catch(fail);
                        }
                        else if (ev.type === "candidate") { if (answered === "set") take(ev.candidate); else if (theirs.length < 60) theirs.push(ev.candidate); }
                        else if (ev.type === "error") fail();
                    }, function (good) { if (!good) fail(); });
                }).catch(fail);
            });
        }
        function hls(fail, came) {
            o.link().call({ type: "camera/stream", entity_id: o.camera, format: "hls" }, function (ok, r) {
                if (over) return;
                if (!ok || !r || !signed(r.url, "/api/hls/")) { fail(); return; }
                var v = element("video");
                playing(v, came, fail);
                v.src = o.url + r.url;
                play(v);
            }, STEP.hls);
        }
        function mjpeg(fail, came) {
            sign("/api/camera_proxy_stream/" + o.camera, function (src) {
                if (!src) { fail(); return; }
                var img = element("img");
                img.alt = "";
                img.onerror = fail;
                img.src = src;
                (function look() {                                    // its "load" comes at the last picture on some browsers: never
                    if (img !== on) return;
                    if (img.naturalWidth) came(img.naturalWidth, img.naturalHeight); else after(200, look);
                })();
            });
        }
        /* The last way: one picture a second, for as long as the card is there */
        function stills() {
            clear();
            (function next(good) {
                if (good && way !== "stills") tell("stills");
                after(good === false ? 3000 : good ? 1000 : 0, function () { picture(next); });
            })();
        }

        function plays(type) { var v = el("video"); try { return !!v.canPlayType(type); } catch (e) { return false; } }
        function start() {
            picture();
            o.link().call({ type: "camera/capabilities", entity_id: o.camera }, function (ok, r) {
                if (over) return;
                var types = ok && r && Array.isArray(r.frontend_stream_types) ? r.frontend_stream_types : ["hls"], ways = [];
                if (types.indexOf("web_rtc") !== -1 && global.RTCPeerConnection && global.MediaStream) ways.push(["webrtc", webrtc]);
                if (types.indexOf("hls") !== -1 && plays("application/vnd.apple.mpegurl")) ways.push(["hls", hls]);
                ways.push(["mjpeg", mjpeg]);
                (function go() { var w = ways.shift(); way = ""; if (w) attempt(w[0], w[1], go); else stills(); })();
            });
        }
        return {
            node: node, start: start, way: function () { return way; },
            /* Full Screen has the camera's sound too, when it sends one: the remote was pressed for it */
            sound: function (yes) { sound = yes; if (on && on.tagName === "VIDEO") { on.muted = !yes; if (yes) play(on); } },
            /* The link is lost: what does not need it goes on (WebRTC, MJPEG) */
            stop: function () { if (over) return; over = true; clear(); if (still) still.removeAttribute("src"); }
        };
    }

    /* ---------- the card ----------
       o: { key, title, text, icon, color, ms, url, token, camera, buttons (false: no key is taken),
            door: null or { id, how: "unlock" | "open" | "run", name }, paused: something was paused for it,
            words: {...}, may(): asked again before the door opens, closed(why) } why: "go", "late", "gone" */
    function show(o) {
        var W = o.words, L = null, V = null, nav = null, shown = false, over = false, full = false, from = 0, why = "gone", asking = 0, tick = 0, held = false, opening = false;
        if (!o.url || !o.token || !CAMERA.test(o.camera)) return null;
        if (o.door && !(DOOR.test(o.door.id) && /^(unlock|open|run)$/.test(o.door.how))) o.door = null;
        if (!styled) { styled = true; document.head.appendChild(el("style", "", CSS)); }

        var foot = el("div", "lcard__foot"), card;
        V = view({ url: o.url, camera: o.camera, words: W, link: function () { return L || NONE; } });
        V.node.appendChild(el("div", "lcard__shade"));
        card = { key: o.key, level: 2, ms: o.ms || 60000, wide: true, icon: o.icon || "bell", color: o.color || "#0a84ff", title: o.title, text: o.text, live: V.node, foot: o.buttons === false ? null : foot, begin: begin, end: end };

        function begin() {
            shown = true;
            from = Date.now();
            if (o.begin) o.begin();
            L = link(o, function () { V.start(); }, function () { if (opening) doorSaid(false, "lost"); if (!V.way()) say(o.text || W.nothing); });
            if (o.buttons === false) return;
            buttons();
            nav = new APL.Nav({ onSelect: press, onBack: back, onKey: function (code, e) { return key(code, e); } });
            nav.setTiles([].slice.call(foot.children));
            tick = setInterval(watch, 250);
            take();
        }
        /* The remote is in use for something else: the buttons wait until it has been still for a moment */
        function take() {
            if (over || !nav || held) return;
            var still = o.quiet ? o.quiet() : 0;
            if (still > 0) { setTimeout(take, still); return; }
            held = true;
            from = Date.now();
            APL.pushNav(nav);
            nav.focus(0);
        }
        function watch() {
            if (over) return;
            if (asking && Date.now() - asking > ASK_MS) { asking = 0; buttons(0); say(o.text); }
            if (o.gone && o.gone()) close("gone");
        }
        function end() {
            if (over) return;
            over = true;
            clearInterval(tick);
            if (nav && held) APL.popNav(nav);
            V.stop();
            if (L) L.close();
            L = null;
            // The card slides out with its last picture, then nothing of it stays on the page
            setTimeout(function () { [V.node, foot].forEach(function (n) { if (n.parentNode) n.parentNode.removeChild(n); }); }, 500);
            if (o.closed) o.closed(why, shown);
        }
        function close(what) { why = what; APL.bubble.hide(o.key); }
        function say(text, title) { card.text = text; card.title = title || o.title; APL.bubble.update(card); }

        var list = [];
        function buttons(at) {
            list = asking ? [["no", W.cancel], ["yes", W.open]] :
                [["go", o.paused ? W.go : W.close], ["full", full ? W.small : W.full]].concat(o.door && (!o.may || o.may()) ? [["door", W.door]] : []);
            foot.innerHTML = "";
            list.forEach(function (b) { foot.appendChild(el("div", "lcard__btn", b[1])); });
            if (!nav) return;
            nav.setTiles([].slice.call(foot.children));
            if (held) nav.focus(at || 0);
        }
        function key(code, e) {
            // A key held down is not a press: the door above all
            if (code === APL.KEY.ENTER && ((e && e.repeat) || Date.now() - from < FRESH)) return true;
            // The Control Center and the App Switcher open as ever; the card gives them the screen (the launcher's hotkeys are asked first)
            return code === APL.KEY.UP || code === APL.KEY.DOWN;
        }
        function back() {
            if (Date.now() - from < 300) return;
            if (asking) { asking = 0; say(o.text); buttons(list.length ? 2 : 0); return; }
            if (full) { size(false); return; }
            close("go");
        }
        function size(yes) {
            full = yes;
            card.full = yes;
            V.sound(yes);
            buttons(1);
            APL.bubble.update(card);
            if (o.full) o.full(yes);
        }
        function press(i) {
            var b = list[i] && list[i][0];
            if (over || !b) return;
            if (b === "go") close("go");
            else if (b === "full") size(!full);
            else if (b === "door") {
                if (opening) return;
                asking = Date.now();
                APL.bubble.more(o.key, 60000);
                say(o.door.name, W.ask);
                buttons(0);                                        // on Cancel: the door is never one press away
            }
            else if (b === "no") { asking = 0; say(o.text); buttons(2); }
            else if (b === "yes") {
                if (Date.now() - asking < SURE) return;
                asking = 0;
                unlock();
                buttons(0);
            }
        }
        function unlock() {
            var d = o.door;
            if (!d || opening || (o.may && !o.may())) { say(o.text); return; }
            opening = true;
            say(W.opening);
            (L || NONE).call({ type: "call_service", domain: d.how === "run" ? "script" : "lock", service: d.how === "run" ? "turn_on" : d.how, service_data: {}, target: { entity_id: d.id } },
                   function (ok, r, e) { doorSaid(ok, e && e.code); }, DOOR_MS);
        }
        function doorSaid(ok, code) {
            opening = false;
            if (over) return;
            say(ok ? (o.door.how === "run" ? W.asked : W.opened) : code === "timeout" || code === "lost" ? W.unsure : W.refused);
            APL.bubble.more(o.key, 60000);
        }

        if (!APL.bubble.show(card)) return null;
        return {
            key: o.key,
            again: function () { if (!over && shown) { from = Date.now(); APL.bubble.more(o.key, o.ms || 60000); } },      // rung again: the same card stays
            close: function () { close("gone"); }, way: V.way, alive: function () { return !over; },
            /* What was playing has stopped, or had not: the first button says it */
            paused: function (yes) { if (o.paused === yes) return; o.paused = yes; if (shown && !over && !asking && o.buttons !== false) buttons(nav && held ? nav.index : 0); }
        };
    }
    var NONE = { call: function (m, done) { if (done) setTimeout(function () { done(false, null, { code: "lost" }); }, 0); return 0; }, listen: function (m, said, done) { this.call(m, done); }, close: function () {} };

    APL.liveCard = { show: show, link: link, view: view, CAMERA: CAMERA, DOOR: DOOR };
})(window);
