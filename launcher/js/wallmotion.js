/* ============================================================
   wallmotion.js: one's own video behind the Home Screen (2.1, Supporter).

   Settings › Appearance › My Video: a video of a USB stick (Samsung, where Vetro reads the stick: it is copied once
   into the launcher's own folder and the stick can go), or the https address of an mp4, sent from the phone.

   The wallpaper is a still picture of the video, its first frame: everything drawn from the wallpaper (the glass, the
   grid) is made from it, and it is what stays whenever the video may not play. Over it the video fades in, muted,
   again and again. A screen has one video decoder, at best two: it is given back, not only paused, as soon as an app
   opens, the launcher is hidden, a trailer or the screen saver plays, a panel or the grid covers the Home Screen, or
   another video of the page plays. Never in Reduce Animations, on a weak graphics chip, nor with the screen in Eco or
   in Power Saving Mode.
   1080p and 150 MB at most: more would slow the whole Home Screen down.

   Kept: "apl.motion" { from, url, name, w, h, secs }, out of the settings copy (an address can hold a key).
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys, T = APL.t, W = APL.wallFeeds, A = APL.account;
    if (!W || !A) return;
    var KEY = "apl.motion", MAX = 150 * 1048576, FREE = 300 * 1048576, SW = 1920, SH = 1080;
    var LOOK_MS = 2000, WAIT = 20000, ECO_MS = 20 * 60000, SULK = 5 * 60000;
    var COVERED = /(^| )(mode-grid|has-(cc|sources|search|settings|profiles|today|tview|fam|photos|folder|alert))( |$)/;

    var conf = null;
    try { conf = JSON.parse(global.localStorage.getItem(KEY) || "null"); } catch (e) {}
    if (!conf || (conf.from !== "usb" && !/^https:/.test(conf.url || ""))) conf = null;
    function name() { return T("My Video"); }
    function ready() { return !!conf && A.supporter(); }
    function el(tag, cls) { var e = document.createElement(tag); e.className = cls; return e; }

    /* Where it is played from: the copy of a USB stick's video has another address each time its helper starts */
    var usbUrl = "";
    function address() {
        if (conf.from !== "usb") return Promise.resolve(conf.url);
        if (usbUrl) return Promise.resolve(usbUrl);
        return sys.wallVideo("look").then(function (v) {
            if (!v.size || !v.url) throw new Error("gone");
            return (usbUrl = v.url);
        });
    }

    /* ---------- its first frame, and what it is ----------
       Read once, when it is chosen: { blob or canvas, w, h, secs }. A site that doesn't allow its video to be read gives
       a canvas that can be shown but not kept: it is drawn again at the next start. */
    function unload(v) {
        v.onloadeddata = v.onseeked = v.onerror = v.onplaying = v.ontimeupdate = null;
        try { v.pause(); v.removeAttribute("src"); v.load(); } catch (e) {}
    }
    function film() {
        var v = el("video", "wallvideo__film");
        v.muted = true; v.setAttribute("muted", ""); v.setAttribute("playsinline", "");
        v.loop = true;
        return v;
    }
    function dark(x) {
        try {
            for (var d = x.getImageData(0, 0, SW, SH).data, i = 0, sum = 0, n = 0; i < d.length; i += 40004) { sum += d[i] + d[i + 1] + d[i + 2]; n++; }
            return sum / n < 24;
        } catch (e) { return false; }
    }
    function study(url, shared) {
        return new Promise(function (ok, no) {
            var v = film(), timer = global.setTimeout(function () { end(new Error("slow")); }, WAIT), sought = false;
            function end(e, r) { global.clearTimeout(timer); unload(v); if (e) no(e); else ok(r); }
            if (shared) v.crossOrigin = "anonymous";
            v.preload = "auto";
            v.onerror = function () { end(new Error("unreadable")); };
            v.onloadeddata = v.onseeked = function () {
                var w = v.videoWidth, h = v.videoHeight, c, x, k, out;
                if (!w || !h) { end(new Error("unreadable")); return; }
                out = { w: w, h: h, secs: isFinite(v.duration) ? Math.round(v.duration) : 0 };
                if (w * h > SW * SH * 1.02) { end(null, out); return; }                    // refused by its size: nothing to draw
                c = document.createElement("canvas"); c.width = SW; c.height = SH;
                x = c.getContext("2d");
                k = Math.max(SW / w, SH / h);
                x.drawImage(v, (SW - w * k) / 2, (SH - h * k) / 2, w * k, h * k);
                // It fades in from black: a little later in it
                if (!sought && out.secs > 4 && dark(x)) { sought = true; v.currentTime = 2; return; }
                try {
                    c.toBlob(function (b) { if (b) { out.blob = b; c.width = c.height = 1; } else out.canvas = c; end(null, out); }, "image/jpeg", 0.88);
                } catch (e) { out.canvas = c; end(null, out); }
            };
            v.src = url;
        });
    }
    function read(url) {
        // Asked in a way that lets its frame be kept, then as any player would
        return study(url, true).catch(function () { return study(url, false); });
    }

    /* ---------- the still picture ---------- */
    var still = { url: "", canvas: null, asked: false }, box = null, video = null;
    function setStill(r) {
        if (still.url) (function (u) { global.setTimeout(function () { global.URL.revokeObjectURL(u); }, 4000); })(still.url);
        still.url = r && r.blob ? global.URL.createObjectURL(r.blob) : "";
        still.canvas = (r && r.canvas) || null;
        still.asked = !!r;
        if (box) { var old = box.querySelector("canvas"); if (old) box.removeChild(old); if (still.canvas) box.insertBefore(still.canvas, box.firstChild); }
    }
    function draws() { return sys.pref("shelfWall") === "video" && sys.pref("shelfArt") === "wall"; }
    function wantStill() {
        if (still.asked || !ready()) return;
        still.asked = true;
        W.keep.get("kv", "still").catch(function () {}).then(function (b) {
            if (b) return { blob: b };
            return address().then(read);
        }).then(function (r) {
            if (!conf) return;
            setStill(r);
            if (draws()) { APL.wallChange.repaint(); check(); }
        }, function () { global.setTimeout(function () { still.asked = false; }, SULK); });
    }

    /* ---------- playing ---------- */
    var on = false, leaving = 0, timer = null, sulk = 0, shutting = 0;
    var eco = { at: 0, on: false, asking: false };
    /* The screen's own Eco: Samsung's picture mode and its Power Saving Mode, read through Vetro and kept a while */
    function saving() {
        if (sys.PREVIEW || APL.platform || (sys.noVetro && sys.noVetro())) return false;
        if (!eco.asking && Date.now() - eco.at > ECO_MS) {
            eco.asking = true;
            Promise.all([sys.native.get("energy").catch(function () { return 0; }), sys.tvItem("pictureMode").catch(function () { return null; })]).then(function (r) {
                eco.on = r[0] === 1 || !!(r[1] && r[1].value === 65552);
            }, function () {}).then(function () { eco.asking = false; eco.at = Date.now(); check(); });
        }
        return !eco.at || eco.on;                                                         // not known yet: the still picture first
    }
    function calm() { return !!sys.pref("reduceMotion") || !!(APL.saverScenes && APL.saverScenes.calm && APL.saverScenes.calm()); }
    function other() {
        return [].some.call(document.querySelectorAll("video"), function (v) { return v !== video && (v.currentSrc || v.src) && !v.paused; });
    }
    function busy() {
        var H = global.CleanFrameHomeApp;
        return COVERED.test(document.body.className) || !!(APL.screensaver && APL.screensaver.isActive()) || !!(APL.trailer && APL.trailer.playing && APL.trailer.playing()) ||
               !!(APL.switcher && APL.switcher.isOpen && APL.switcher.isOpen()) || !!(H && H.isOpen && H.isOpen());
    }
    function mine() { return !!W.now() && W.now() === W.get("video"); }
    function check() {
        var it = mine(), front = it && !document.hidden && !APL.ccOverlay;
        // Looked at every two seconds while it is the wallpaper: a trailer, another video say nothing when they start
        if (front && !timer) timer = global.setInterval(check, LOOK_MS);
        else if (!front && timer) { global.clearInterval(timer); timer = null; }
        if (it) wantStill();
        var seen = front && W.live() && !COVERED.test(document.body.className);
        if (box) box.classList.toggle("is-on", seen);
        var may = seen && !leaving && Date.now() >= sulk && (still.url || still.canvas) && !calm() && !busy() && !other() && !saving();
        if (may && !on) play(); else if (!may && on) stop(document.hidden || !!leaving || !it || !COVERED.test(document.body.className));
    }
    function build() {
        box = el("div", "wallvideo");
        if (still.canvas) box.appendChild(still.canvas);
        video = film();
        box.appendChild(video);
        // Over every picture of the Top Shelf, under a trailer, the shade and all the rest
        document.body.insertBefore(box, document.getElementById("trailerLayer") || document.getElementById("bgBlur"));
        box.classList.add("is-on");
    }
    function play() {
        if (!box) build();
        global.clearTimeout(shutting);
        shutting = 0;
        on = true;
        var turn = play.turn = {};
        address().then(function (url) {
            if (!on || play.turn !== turn) return;
            var late = global.setTimeout(failed, WAIT);
            function failed() {
                global.clearTimeout(late);
                if (play.turn !== turn) return;
                usbUrl = "";
                sulk = Date.now() + SULK;                                                // no network, or no decoder free: the still picture, and another try later
                stop(true);
            }
            video.onerror = failed;
            video.ontimeupdate = function () {
                if (!video.currentTime || !video.videoWidth) return;
                global.clearTimeout(late);
                video.ontimeupdate = null;
                if (on) video.classList.add("is-on");
            };
            video.src = url;
            var p = video.play();
            if (p && p.catch) p.catch(function () {});
        }, function () { usbUrl = ""; if (play.turn === turn) { sulk = Date.now() + SULK; stop(true); } });
    }
    /* now: the decoder is wanted elsewhere at this very moment; else the video fades away first */
    function stop(now) {
        on = false;
        play.turn = null;
        global.clearTimeout(shutting);
        video.classList.remove("is-on");
        try { video.pause(); } catch (e) {}
        if (now) { unload(video); shutting = 0; }
        else shutting = global.setTimeout(function () { shutting = 0; if (!on) unload(video); }, 450);
    }
    /* An app opens (launcher.js showVeil): before it even asks for its decoder */
    function leave() {
        global.clearTimeout(leaving);
        leaving = global.setTimeout(function () { leaving = 0; check(); }, 6000);
        if (on || shutting) stop(true);
    }
    document.addEventListener("visibilitychange", function () { if (!document.hidden && leaving) { global.clearTimeout(leaving); leaving = 0; } if (document.hidden && (on || shutting)) stop(true); });
    W.watch(check);
    if (sys.onPref) sys.onPref("reduceMotion", check);

    W.add("video", {
        name: name, ready: ready, css: "#07080c",
        here: function () { return !!conf || usb() || phone(); },
        url: function () { wantStill(); return still.url; },
        ask: function (then) { need(function () { if (conf) then(); else offer(then); }); },
        // Another video behind the Home Screen, free; a screen that shouldn't play any keeps to a picture
        instead: function () { return calm() ? "pic:dusk" : global.APL_STORE ? "sky" : "aerial"; }
    });

    /* ---------- choosing it ---------- */
    var after = null;
    function need(run) { A.need(name(), run, function () { if (A.supporter()) run(); }); }
    function keep(c, r) {
        if (on || shutting) stop(true);
        conf = { from: c.from, url: c.url || "", name: String(c.name || "").slice(0, 60), w: r.w, h: r.h, secs: r.secs };
        sulk = 0;
        sys.save(KEY, conf);
        setStill(r);
        var kept = r.blob ? W.keep.put("kv", "still", r.blob) : W.keep.del("kv", "still");
        return kept.catch(function () {}).then(function () {
            var then = after;
            after = null;
            if (then) then(); else if (draws()) { if (APL.restyleArt) APL.restyleArt(); W.look(); }
            if (APL.settings.isOpen()) APL.settings.reload("video");
            return T("The video is ready.") + (then || draws() ? "" : " " + T("Choose My Video as the wallpaper."));
        });
    }
    function tooBig(r) { return new Error(T("This video is {w} × {h}: 1080p at most, or the whole Home Screen slows down.", { w: r.w, h: r.h })); }
    function tooHeavy(bytes) { return new Error(T("This video is {n} MB: 150 at most. A short one that loops is enough.", { n: Math.round(bytes / 1048576) })); }
    function web(text, say) {
        var url = String(text || "").trim(), m = /^https:\/\/[^\s\/?#@]+(\/[^\s]*)$/i.exec(url);
        if (!m || url.length > 1500) return Promise.reject(new Error(T("This isn't the https address of a video.")));
        say(T("Looking at the video…"));
        // Its weight, when the site says it
        return global.fetch(url, { method: "HEAD", credentials: "omit" }).then(function (r) { return r.ok ? Number(r.headers.get("content-length")) || 0 : 0; }, function () { return 0; }).then(function (bytes) {
            if (bytes > MAX) throw tooHeavy(bytes);
            return read(url).catch(function () { throw new Error(T("The screen can't play this address. It must be the video file itself (.mp4), not a page that shows it.")); });
        }).then(function (r) {
            if (!r.blob && !r.canvas) throw tooBig(r);
            var last = m[1].split(/[?#]/)[0].split("/").pop();
            try { last = decodeURIComponent(last); } catch (e) {}
            if (conf && conf.from === "usb") sys.wallVideo("gone").catch(function () {});
            return keep({ from: "web", url: url, name: last || T("Video") }, r);
        });
    }
    /* ---------- from a USB stick (Samsung, through Vetro's shell) ----------
       No backslash in the commands: Vetro doubles them (genart.js). */
    function quote(p) { return "'" + String(p).replace(/'/g, "'\"'\"'") + "'"; }
    function usb() { return !!(APL.wallpapers && APL.wallpapers.canImport()); }
    function sticks() {
        return sys.exec("for d in /opt/media/USBDrive*; do [ -d \"$d\" ] && find \"$d\" -maxdepth 5 -type f 2>/dev/null; done | " +
                        "grep -i -E '[.](mp4|m4v|mov)$' | grep -v '/[.]' | head -200; ls -d /opt/media/USBDrive* 2>/dev/null | wc -l").then(function (r) {
            var lines = String(r.output || "").split("\n").map(function (l) { return l.trim(); }).filter(Boolean), n = parseInt(lines.pop(), 10) || 0;
            if (!n) throw new Error(T("No USB stick found: plug one into the screen, then try again."));
            if (!lines.length) throw new Error(T("No video found on the USB stick (MP4)."));
            return lines;
        });
    }
    var copying = false;
    function copy(path) {
        if (copying) return Promise.reject(new Error(T("One moment…")));
        copying = true;
        var size = 0, replaced = false;
        return sys.exec("stat -c %s " + quote(path) + "; df -k /opt/usr | tail -1 | awk '{print $4}'").then(function (r) {
            var l = String(r.output || "").split("\n").map(function (x) { return parseInt(x, 10); }).filter(function (x) { return x >= 0; });
            size = l[0] || 0;
            if (!size) throw new Error(T("The video could not be read."));
            if (size > MAX) throw tooHeavy(size);
            if (l.length > 1 && l[1] * 1024 < size + FREE) throw new Error(T("There isn't enough room left on the screen for this video."));
            return sys.wallVideo("new");
        }).then(function (v) {
            replaced = true;
            if (!v.path) throw new Error(T("The video could not be kept on this screen."));
            if (on || shutting) stop(true);
            return sys.exec("cat " + quote(path) + " > " + quote(v.path) + "; echo done");
        }).then(function () { return sys.wallVideo("look"); }).then(function (v) {
            if (v.size !== size) throw new Error(T("The video could not be kept on this screen."));
            usbUrl = v.url;
            return read(v.url).catch(function () { throw new Error(T("The screen can't play this video: MP4 with H.264 works everywhere.")); });
        }).then(function (r) {
            if (!r.blob && !r.canvas) throw tooBig(r);
            return keep({ from: "usb", name: path.split("/").pop().replace(/[.][^.]+$/, "") }, r);
        }).then(function (t) { copying = false; return t; }, function (e) {
            copying = false;
            // The last copy was replaced by one that doesn't play: nothing is left of either
            if (replaced) {
                usbUrl = "";
                if (conf && conf.from === "usb") forget(); else sys.wallVideo("gone").catch(function () {});
            }
            throw e;
        });
    }
    function usbRows() {
        return sticks().then(function (l) {
            return l.map(function (path) {
                var parts = path.split("/");
                return { type: "action", label: parts[parts.length - 1], desc: parts.slice(4, -1).join(" › ") || T("USB Stick"), run: function () {
                    APL.toast(T("Copying the video…"));
                    copy(path).then(function (t) { APL.toast(t, true); APL.settings.back(1); APL.settings.reload("video"); }, function (e) { APL.toast(e.message); });
                } };
            });
        });
    }
    function forget() {
        var was = conf;
        if (video && (on || shutting)) stop(true);
        conf = null; usbUrl = "";
        sys.save(KEY, null);                                          // its second copy too (system.js)
        W.keep.del("kv", "still").catch(function () {});
        if (was && was.from === "usb") sys.wallVideo("gone").catch(function () {});
        if (sys.pref("shelfWall") === "video") { sys.setPref("shelfWall", "pic:dusk"); if (APL.restyleArt) APL.restyleArt(); }
        setStill(null);
        W.look();
    }
    function phone() { return !!(APL.phone && APL.phone.available()); }
    function fromPhone() { APL.phone.open({ section: "film", why: T("Scan the code with your phone's camera, on the same network as the screen, then paste the address of the video under My Video.") }); }
    function fromUsb() { usbRows().then(function (l) { APL.settings.push({ label: T("From a USB Stick"), icon: "photo", id: "videos", children: l, load: usbRows }); }, function (e) { APL.toast(e.message); }); }
    function offer(then) {
        after = then;
        var b = [{ label: T("Not Now"), run: function () { after = null; } }];
        if (usb()) b.unshift({ label: T("From a USB Stick"), run: function () { global.setTimeout(fromUsb, 300); } });
        if (phone()) b.unshift({ label: T("From Your Phone"), run: function () { global.setTimeout(fromPhone, 300); } });
        APL.alert({ title: name(), message: T("A video of your own behind the Home Screen, without its sound, again and again. 1080p and 150 MB at most."), buttons: b });
    }
    function clock(s) { return s ? Math.floor(s / 60) + ":" + ("0" + s % 60).slice(-2) : ""; }
    function rows() {
        var out = [];
        if (conf) out.push({ type: "info", label: conf.name || name(), get: function () { return conf ? [conf.w + " × " + conf.h, clock(conf.secs)].filter(Boolean).join(" · ") : ""; },
            desc: conf.from === "usb" ? T("Kept on this screen: the USB stick can go.") : T("Read from its address each time the Home Screen shows it.") });
        if (phone()) out.push({ type: "action", label: T("From Your Phone"), icon: "phone", run: function () { after = null; fromPhone(); }, desc: T("Shows a code: scan it with your phone, and paste the https address of an MP4 file there.") });
        if (usb()) out.push({ type: "dynamic", label: T("From a USB Stick"), load: function () { after = null; return usbRows(); }, desc: T("The videos of the USB stick plugged into the screen. The one chosen is copied, then the stick can go.") });
        if (conf) out.push({ type: "action", label: T("Delete"), icon: "trash", run: function (done) { forget(); done(true); }, desc: T("Takes the video off this screen.") });
        return Promise.resolve(out);
    }

    if (APL.phone && APL.phone.add) APL.phone.add({
        html: function (field, esc) {
            if (!A.supporter()) return "";
            return '<section id="film"><h2>' + esc(name()) + "</h2><p>" + esc(T("The https address of an MP4 file, for the wallpaper: the file itself, not a page that shows it. 1080p and 150 MB at most.")) + "</p>" +
                field("filmUrl", T("Address"), "url", "", "https://….mp4") + '<button id="filmSend">' + esc(T("Send to the Screen")) + '</button><div class="st" id="filmSt"></div></section>';
        },
        script: "if($('filmSend'))$('filmSend').onclick=function(){var u=$('filmUrl').value.trim();if(!u){say('filmSt',X.texts.empty,true);return;}send({type:'film',url:u},'filmSt');};",
        handle: function (o, say) {
            if (o.type !== "film") return false;
            if (!A.supporter()) { say(T("{what} comes with Supporter.", { what: name() })); return true; }
            web(o.url, say).then(function (t) { say(t); APL.toast(t, true); }, function (e) { say(e.message); });
            return true;
        }
    });

    APL.wallMotion = {
        leave: leave,
        row: function () {
            if (!usb() && !phone()) return null;                                            // no way to give it one on this screen
            return { type: "action", label: name(), icon: "photo", next: true, get: function () { return A.supporter() ? (conf ? conf.name : "") : T("Supporter"); },
                run: function () { need(function () { rows().then(function (l) { APL.settings.push({ label: name(), icon: "photo", id: "video", children: l, load: rows }); }); }); },
                desc: T("A video of your own behind the Home Screen. It stops by itself whenever something else plays.") };
        },
        // For the tests
        web: web, copy: copy, playing: function () { return on; }, conf: function () { return conf; }, check: check
    };
})(window);
