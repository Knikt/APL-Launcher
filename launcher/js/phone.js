/* ============================================================
   js/phone.js - From Your Phone (1.3.16, #85, #71).

   A page on the phone, for what is long to type with a remote: Home Assistant's
   address and token, the API keys (TMDB, YouTube, Fanart.tv), a Jellyfin or Emby
   server (2.0, js/mediaserver.js), and a copy of the
   launcher's settings (app order, hidden apps, profiles, appearance) to keep on
   the phone and to send back after a reset. Since 2.0, photos too (photos.js).

   The launcher's own service on the screen opens a small web server while this
   panel is open, 15 minutes at most: Samsung's bridge (bridge/service.js, or the
   .NET bridge of the full package), LG's service (webos/service/phone.js), the
   Android app (PhoneServer.kt). It serves this page at http://<screen>:8773/<code>,
   with a random code that changes every time, and keeps what the phone sends to
   /<code>/send until the launcher reads it. Nothing goes through the Internet.

   ES5: the screens' browsers are old.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys;
    var MINUTES = 15, POLL_MS = 1500, BUSY_MS = 120, PART = 3000;
    var KEY_NAMES = ["tmdb", "youtube", "fanart"];
    var TYPED = "apl.keysTyped";                 // the keys sent from the phone, on Samsung and LG (not in the settings copy)

    /* ---------- the keys sent from the phone: used before the package's own (liveshelf.js reads them at start) ---------- */
    function typedKeys() {
        try { var k = JSON.parse(global.localStorage.getItem(TYPED) || "{}"); return k && typeof k === "object" ? k : {}; } catch (e) { return {}; }
    }

    /* ---------- the service that serves the page, on each platform ---------- */
    function transport() {
        var B = global.APLAndroid, P = APL.platform;
        if (B && B.phoneStart) {
            return {
                start: function (code) { return Promise.resolve(JSON.parse(B.phoneStart(code, MINUTES) || "{}")); },
                page: function (html) { return Promise.resolve(B.phonePage(html)); },
                poll: function () { return Promise.resolve(JSON.parse(B.phonePoll() || "{}")); },
                stop: function () { try { B.phoneStop(); } catch (e) {} }
            };
        }
        if (P && P.service && P.name !== "android") {          // LG (webos.js)
            return {
                start: function (code) { return P.service("phone", { action: "start", code: code, minutes: MINUTES }); },
                page: function (html) { return pieces(html, function (part, parts, text) { return P.service("phone", { action: "page", part: part, parts: parts, text: text }); }); },
                poll: function () { return P.service("phone", { action: "poll" }); },
                stop: function () { P.service("phone", { action: "stop" }).catch(function () {}); }
            };
        }
        if (sys.bridge && !sys.PREVIEW) {                       // Samsung: the launcher's bridge
            var ask = function (method, path, body) {
                return sys.bridge(method, path, body || "", 20000).then(function (r) {
                    if (r.status >= 400) throw new Error("phone " + r.status);
                    return JSON.parse(r.body || "{}");
                });
            };
            return {
                start: function (code) { return ask("POST", "/phone-start", JSON.stringify({ code: code, minutes: MINUTES })); },
                page: function (html) { return pieces(html, function (part, parts, text) { return ask("POST", "/phone-page?part=" + part + "&parts=" + parts, text); }); },
                poll: function () { return ask("GET", "/phone-poll"); },
                stop: function () { ask("POST", "/phone-stop").catch(function () {}); }
            };
        }
        return null;
    }
    /* A message to the service is small on Samsung (a message port): the page goes in pieces, one after the other */
    function pieces(text, send) {
        var list = [], from = 0, i = 0;
        do {
            var to = Math.min(text.length, from + PART), last = text.charCodeAt(to - 1);
            if (to < text.length && last >= 0xD800 && last < 0xDC00) to--;      // an emoji is two characters: never cut in half
            list.push(text.slice(from, to));
            from = to;
        } while (from < text.length);
        return (function next() {
            if (i >= list.length) return Promise.resolve();
            var at = i++;
            return send(at, list.length, list[at]).then(next);
        })();
    }

    function code() {
        var chars = "abcdefghijkmnpqrstuvwxyz23456789", out = "", bytes = [];
        try { bytes = global.crypto.getRandomValues(new Uint8Array(12)); } catch (e) {}
        for (var i = 0; i < 12; i++) out += chars.charAt((bytes[i] !== undefined ? bytes[i] : Math.floor(Math.random() * 256)) % chars.length);
        return out;
    }

    /* ---------- the page itself ---------- */
    function esc(s) {
        return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }
    function screenName() {
        try { var p = sys.product(); return (p && (p.name || p.model)) || ""; } catch (e) { return ""; }
    }
    function haAddress() {
        var ha = global.CleanFrameHA;
        return (ha && ha.dashboardUrl && ha.dashboardUrl()) || "";
    }
    /* special (2.0): a page for one thing, asked for by another file (appstyle.js, a picture for a tile) instead of
       the sections below: { message, texts, script, html(esc), handle(message, say), closed() }, and alert: the
       question to show the code in instead of APL.alert (pin.js, over its pad)
       wants (2.0): "photos" when it was opened to add photos: their section comes first */
    function pageHtml(special, wants) {
        var t = APL.t, P = special ? null : APL.photos;
        var data = {
            app: "APL Launcher", kind: "settings", version: 1, made: new Date().toISOString(),
            from: screenName(), launcher: sys.version, settings: !special && sys.settingsCopy ? sys.settingsCopy() : {}
        };
        var texts = {
            sent: t("Sent. Look at the screen."), failed: t("The screen did not answer. Is the panel still open on the screen?"),
            pick: t("Choose a copy saved from APL Launcher first."), bad: t("This file is not a copy of APL Launcher's settings."),
            empty: t("Type something first."),
            sending: t("Sending photo {n} of {total}…"), sentAll: t("Photos sent: {n}. Look at the screen."),
            unread: t("Photos that could not be read: {n}."), room: t("There is only room for {n} more: the first ones were sent."),
            full: t("The screen has no room for more photos. Delete some on the screen first.")
        }, k;
        if (special) for (k in special.texts) texts[k] = special.texts[k];
        var json = JSON.stringify({ data: data, texts: texts, left: P ? P.left() : 0 }).replace(/</g, "\\u003c");
        function field(id, label, type, value, hint) {
            return '<label for="' + id + '">' + esc(label) + '</label><input id="' + id + '" type="' + type + '" autocomplete="off" autocapitalize="off" spellcheck="false" value="' +
                   esc(value || "") + '"' + (hint ? ' placeholder="' + esc(hint) + '"' : "") + ">";
        }
        // 2.0: first on the page when it was opened for them (My Photos), else after the keys
        var photos = !P ? "" : "<section><h2>" + esc(t("Your Photos")) + "</h2><p>" + esc(t("For the wallpaper and the screen saver. They go straight to the screen and stay there.")) + "</p>" +
            '<button id="photoPick">' + esc(t("Choose Photos")) + '</button><input id="photoFiles" type="file" accept="image/*" multiple style="display:none">' +
            '<div class="bar" id="photoBar"><i></i></div><div class="st" id="photoSt"></div></section>';
        return '<!DOCTYPE html><html lang="' + esc(APL.lang || "en") + '"><head><meta charset="utf-8">' +
            '<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer">' +
            "<title>APL Launcher</title><style>" +
            "body{margin:0;padding:24px 18px 48px;background:#000;color:#f5f5f7;font:17px/1.45 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif}" +
            "h1{font-size:28px;margin:0 0 4px}h2{font-size:20px;margin:0 0 6px}.sub{color:#98989d;margin:0 0 22px}" +
            "section{background:#1c1c1e;border-radius:18px;padding:18px;margin:0 0 18px}p{margin:0 0 12px;color:#c7c7cc}" +
            "label{display:block;font-size:14px;color:#98989d;margin:10px 0 4px}" +
            "input{box-sizing:border-box;width:100%;font:inherit;color:#fff;background:#2c2c2e;border:0;border-radius:12px;padding:12px}" +
            "button{font:inherit;font-weight:600;color:#000;background:#fff;border:0;border-radius:14px;padding:12px 18px;margin:14px 8px 0 0}" +
            "button.alt{background:#3a3a3c;color:#fff}.st{min-height:1.4em;margin-top:10px;color:#30d158}.st.bad{color:#ff453a}" +
            ".bar{display:none;height:6px;border-radius:3px;background:#3a3a3c;margin-top:16px;overflow:hidden}.bar i{display:block;height:100%;width:0;background:#30d158;border-radius:3px}button:disabled{opacity:.4}" +
            "</style></head><body>" +
            "<h1>APL Launcher</h1><p class=\"sub\">" + esc(screenName()) + "</p>" +
            (special ? special.html(esc) : (wants === "photos" ? photos : "") +
            '<section><h2>Home Assistant</h2><p>' + esc(t("The address of your Home Assistant and a long-lived access token (in Home Assistant: your profile, Security, Long-lived access tokens).")) + "</p>" +
            field("haUrl", t("Address"), "url", haAddress(), "http://homeassistant.local:8123") +
            field("haToken", t("Token"), "password", "", "") +
            '<button id="haSend">' + esc(t("Send to the Screen")) + '</button><div class="st" id="haSt"></div></section>' +
            "<section><h2>" + esc(t("Online Services")) + "</h2><p>" + esc(t("Keys for films, series and videos in the Top Shelf. Leave a box empty to keep the key the screen has.")) + "</p>" +
            field("tmdb", t("TMDB Key"), "text", "", "") + field("youtube", t("YouTube Key"), "text", "", "") + field("fanart", t("Fanart.tv Key"), "text", "", "") +
            '<button id="keysSend">' + esc(t("Send to the Screen")) + '</button><div class="st" id="keysSt"></div></section>' +
            // (2.0) js/mediaserver.js
            "<section id=\"media\"><h2>" + esc(t("Jellyfin or Emby")) + "</h2><p>" + esc(t("What you were watching on your own server, in Up Next. On Jellyfin the address is enough: the screen then shows a Quick Connect code.")) + "</p>" +
            field("msUrl", t("Address"), "url", "", "192.168.1.20:8096") + field("msUser", t("User Name (optional on Jellyfin)"), "text", "", "") + field("msPw", t("Password"), "password", "", "") +
            '<button id="msSend">' + esc(t("Send to the Screen")) + '</button><div class="st" id="msSt"></div></section>' +
            (wants === "photos" ? "" : photos) +
            "<section><h2>" + esc(t("Back Up Your Settings")) + "</h2><p>" + esc(t("Keep a copy of the app order, hidden apps, folders, profiles and appearance on your phone. After a reset, send it back from here.")) + "</p>" +
            '<button id="save">' + esc(t("Save a Copy")) + '</button><button class="alt" id="pick">' + esc(t("Send a Copy Back")) + "</button>" +
            '<input id="file" type="file" accept=".json,application/json" style="display:none"><div class="st" id="copySt"></div></section>' + more.map(function (m) { return m.html(field, esc); }).join("")) +
            "<script>var X=" + json + ";" + PHONE_COMMON + (special ? special.script : PHONE_SCRIPT + (P ? PHONE_PHOTOS : "") + more.map(function (m) { return m.script; }).join("") +
                "if(location.hash){var h=$(location.hash.slice(1));if(h)h.scrollIntoView();}") + "</script></body></html>";
    }
    /* (2.0) What other files add to the page: { html(field, esc) its section, script (run on the phone),
       handle(message, say) true if the message was its own } (today.js) */
    var more = [];
    /* Runs on the phone */
    var PHONE_COMMON = [
        "function $(i){return document.getElementById(i);}",
        "function say(id,text,bad){var e=$(id);e.textContent=text;e.className='st'+(bad?' bad':'');}",
        "function send(o,id){var x=new XMLHttpRequest();x.open('POST',location.pathname.replace(/\\/$/,'')+'/send');x.setRequestHeader('Content-Type','application/json');",
        "x.onload=function(){say(id,x.status==200?X.texts.sent:X.texts.failed,x.status!=200);};x.onerror=function(){say(id,X.texts.failed,true);};x.send(JSON.stringify(o));}"
    ].join("");
    var PHONE_SCRIPT = [
        "$('haSend').onclick=function(){var u=$('haUrl').value.trim(),k=$('haToken').value.trim();if(!u||!k){say('haSt',X.texts.empty,true);return;}send({type:'ha',url:u,token:k},'haSt');};",
        "$('keysSend').onclick=function(){var o={type:'keys'},n=0;['tmdb','youtube','fanart'].forEach(function(k){var v=$(k).value.replace(/\\s+/g,'');if(v){o[k]=v;n++;}});if(!n){say('keysSt',X.texts.empty,true);return;}send(o,'keysSt');};",
        "$('msSend').onclick=function(){var u=$('msUrl').value.trim();if(!u){say('msSt',X.texts.empty,true);return;}send({type:'media',url:u,user:$('msUser').value.trim(),password:$('msPw').value},'msSt');$('msPw').value='';};",
        "$('save').onclick=function(){var b=new Blob([JSON.stringify(X.data,null,1)],{type:'application/json'}),a=document.createElement('a');",
        "a.href=URL.createObjectURL(b);a.download='apl-launcher-settings-'+X.data.made.slice(0,10)+'.json';document.body.appendChild(a);a.click();setTimeout(function(){URL.revokeObjectURL(a.href);a.remove();},2000);};",
        "$('pick').onclick=function(){$('file').click();};",
        "$('file').onchange=function(){var f=this.files&&this.files[0];if(!f){say('copySt',X.texts.pick,true);return;}var r=new FileReader();",
        "r.onload=function(){var d;try{d=JSON.parse(r.result);}catch(e){}if(!d||d.app!=='APL Launcher'||d.kind!=='settings'||typeof d.settings!=='object'){say('copySt',X.texts.bad,true);return;}",
        "send({type:'restore',copy:d},'copySt');};r.readAsText(f);this.value='';};"
    ].join("");

    /* Photos, on the phone too: each one made the screen's size there (Safari reads its own HEIC), the same cut as
       photos.js framed(), then sent in pieces of base64, one at a time. 429: the screen hasn't taken the last ones yet,
       the same piece again a moment later. */
    var PHONE_PHOTOS = [
        "var PIECE=200000,busy=false;function fill(t,o){return t.replace(/\\{(\\w+)\\}/g,function(a,k){return o[k];});}",
        "function bar(p){$('photoBar').style.display=p<0?'none':'block';$('photoBar').firstChild.style.width=Math.round(100*p)+'%';}",
        "function shrink(file,then){var u=URL.createObjectURL(file),im=new Image();im.onerror=function(){URL.revokeObjectURL(u);then(null);};im.onload=function(){",
        "var w=im.naturalWidth,h=im.naturalHeight,r=w/h,sx=0,sy=0,sw=w,sh=h,W=1920,H=1080;",
        "if(r>=1.25&&r<=2.2){if(r>W/H){sw=h*W/H;sx=(w-sw)/2;}else{sh=w*H/W;sy=(h-sh)*0.42;}}",
        "var k=Math.min(1,W/sw,H/sh),c=document.createElement('canvas'),x,q=0.88,d='';c.width=Math.max(1,Math.round(sw*k));c.height=Math.max(1,Math.round(sh*k));",
        "try{x=c.getContext('2d');x.imageSmoothingEnabled=true;x.imageSmoothingQuality='high';x.drawImage(im,sx,sy,sw,sh,0,0,c.width,c.height);",
        "do{d=c.toDataURL('image/jpeg',q);q-=0.1;}while(d.length>1200000&&q>0.4);}catch(e){}URL.revokeObjectURL(u);c.width=c.height=1;d=d.split(',')[1]||'';then(d.length>100?d:null);};im.src=u;}",
        "function post(o,tries,then){var x=new XMLHttpRequest();x.open('POST',location.pathname.replace(/\\/$/,'')+'/send');x.setRequestHeader('Content-Type','application/json');x.timeout=30000;",
        "var again=function(){if(tries>40)then(false);else setTimeout(function(){post(o,tries+1,then);},700);};",
        "x.onload=function(){if(x.status==200)then(true);else if(x.status==429)again();else then(false);};",
        "x.onerror=x.ontimeout=function(){if(tries>4)then(false);else{tries+=8;again();}};x.send(JSON.stringify(o));}",
        "function sendAll(files){var n=0,sent=0,bad=0,cut=files.length>X.left,of=Math.min(files.length,X.left);busy=true;$('photoPick').disabled=true;",
        "function end(text,wrong){busy=false;$('photoPick').disabled=false;bar(-1);X.left-=sent;say('photoSt',text,wrong);}",
        "function next(){if(n>=of){end([fill(X.texts.sentAll,{n:sent}),bad?fill(X.texts.unread,{n:bad}):'',cut?fill(X.texts.room,{n:of}):''].join(' ').trim(),!sent);return;}",
        "var f=files[n++];say('photoSt',fill(X.texts.sending,{n:n,total:of}));bar((n-1)/of);",
        "shrink(f,function(d){var data=d||'',parts=Math.max(1,Math.ceil(data.length/PIECE)),p=0,id=Date.now().toString(36)+'-'+n;if(!d)bad++;",
        "(function piece(){if(p>=parts){if(d)sent++;bar(n/of);next();return;}",
        "post({type:'photo',id:id,name:f.name,n:n,of:of,part:p,parts:parts,data:data.substr(p*PIECE,PIECE)},0,function(ok){if(!ok){end(X.texts.failed,true);return;}p++;bar((n-1+p/parts)/of);piece();});})();});}",
        "next();}",
        "$('photoPick').onclick=function(){if(X.left<1){say('photoSt',X.texts.full,true);return;}$('photoFiles').click();};",
        "$('photoFiles').onchange=function(){var l=[].slice.call(this.files||[]);this.value='';if(l.length&&!busy)sendAll(l);};",
        "window.onbeforeunload=function(){if(busy)return X.texts.failed;};"
    ].join("");

    /* ---------- the panel on the screen ---------- */
    var session = null;

    /* what: "photos" when it is opened to add photos (photos.js), a page for one thing (pageHtml's special),
       the part of the usual page the phone opens on, by its id (more), { why, section }
       the same with what the panel says (mediaserver.js), or nothing */
    function open(what) {
        var special = what && what.html ? what : null, wants = what === "photos" ? what : "", section = typeof what === "string" && !wants ? what : (what && what.section) || "";
        var tr = transport();
        if (!tr) { APL.toast(APL.t("Not available on this screen")); return; }
        close();
        var s = { tr: tr, code: code(), timer: 0, closed: false, status: null, special: special, wants: wants, until: Date.now() + MINUTES * 60000 };
        session = s;
        var box = document.createElement("div"), qr = document.createElement("div"), url = document.createElement("div"), status = document.createElement("div");
        box.className = "aplalert__qr phone";
        url.className = "aplalert__qrurl";
        status.className = "phone__status";
        status.textContent = APL.t("Starting…");
        box.appendChild(qr); box.appendChild(url); box.appendChild(status);
        s.status = status;
        s.panel = ((special && special.alert) || APL.alert)({ title: wants ? APL.t("Add From Your Phone") : APL.t("From Your Phone"),
                    message: special ? special.message : what && what.why ? what.why : wants ? APL.t("Scan the code with your phone's camera, on the same network as the screen, then choose your photos.") :
                             section ? APL.t("Scan the code with your phone's camera, on the same network as the screen, and paste the address there.") :
                             APL.t("Scan the code with your phone's camera, on the same network as the screen: Home Assistant, the keys and a copy of your settings, typed on the phone."),
                    node: box, buttons: [{ label: APL.t("Close") }],
                    onClose: function () { stop(s); if (special && special.closed) special.closed(); } });
        tr.start(s.code).then(function (r) {
            if (s.closed) return;
            // A home network's address first (a VPN's or a virtual one comes before it at times)
            var ips = (r && r.ips) || [], ip = ips.filter(function (a) { return /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a); })[0] || ips[0];
            if (!r || !r.port || !ip) throw new Error("no port");
            var link = "http://" + ip + ":" + r.port + "/" + s.code;
            return tr.page(pageHtml(special, wants)).then(function () {
                if (s.closed) return;
                if (APL.qr) qr.appendChild(APL.qr.canvas(link + (section ? "#" + section : ""), 360));
                url.textContent = link.replace(/^http:\/\//, "");
                status.textContent = APL.t("Waiting for your phone…");
                poll(s);
            });
        }).catch(function (e) {
            if (s.closed) return;
            status.textContent = APL.t("The page for the phone could not open: {error}", { error: (e && e.message) || "?" });
        });
    }

    function poll(s) {
        if (s.closed) return;
        if (Date.now() > s.until) { stop(s); shut(s); return; }
        s.timer = setTimeout(function () {
            s.tr.poll().then(function (r) {
                if (s.closed) return;
                s.busy = !!(r && (r.more || (r.msgs && r.msgs.length)));       // 2.0: photos come one behind the other
                ((r && r.msgs) || []).forEach(function (m) {
                    var o = null;
                    try { o = typeof m === "string" ? JSON.parse(m) : m; } catch (e) {}
                    if (o) handle(s, o);
                });
                poll(s);
            }, function () { s.busy = false; poll(s); });
        }, s.busy ? BUSY_MS : POLL_MS);
    }

    function stop(s) {
        if (!s || s.closed) return;
        s.closed = true;
        clearTimeout(s.timer);
        s.tr.stop();
        if (session === s) session = null;
    }
    function shut(s) { if (s.special && s.special.alert) s.panel.close(); else if (APL.alert.isOpen && APL.alert.isOpen()) APL.alert.close(); }
    function close() { if (session) { var s = session; stop(s); shut(s); } }

    /* code: something to type on another screen, in large under the text */
    function say(s, text, code) {
        if (!s || !s.status) return;
        s.status.textContent = text;
        if (!code) return;
        var big = document.createElement("div");
        big.className = "phone__code";
        big.textContent = code;
        s.status.appendChild(big);
    }

    function handle(s, o) {
        if (s.special) { s.special.handle(o, function (text) { say(s, text); }); return; }
        if (o.type === "photo" && APL.photos) {
            if (APL.screensaver) APL.screensaver.touch();                      // somebody is there: no screen saver over this
            APL.photos.receive(o, function (text, over) {
                say(s, text);
                // The page again, with the places left now, for a phone that opens it once more
                if (over && !s.closed) s.tr.page(pageHtml(null, s.wants)).catch(function () {});
            });
            return;
        }
        if (more.some(function (m) { return m.handle(o, function (text) { if (s.closed) APL.toast(text); else say(s, text); }); })) return;
        if (o.type === "ha") {
            var ha = global.CleanFrameHA;
            if (!ha || !ha.setToken) { say(s, APL.t("Not available on this screen")); return; }
            say(s, APL.t("Checking with Home Assistant…"));
            ha.setToken(String(o.url || ""), String(o.token || ""), function (err) {
                say(s, err ? err : APL.t("Home Assistant is connected. The Home app shows your home."));
                if (err) return;
                APL.toast(APL.t("Home Assistant is connected."), true);
                if (APL.refreshHome) APL.refreshHome();          // the Home tile comes with the token, as after the connect screen (home-app.js)
            });
            return;
        }
        if (o.type === "media") {                                  // (2.0) Jellyfin or Emby, for Up Next
            if (!APL.mediaServer) { say(s, APL.t("Not available on this screen")); return; }
            var turn = s.media = (s.media || 0) + 1;              // sent again: the first answer no longer counts
            APL.mediaServer.connect({ url: o.url, user: o.user, password: o.password },
                function (text, code) { if (s.media === turn) say(s, text, code); },
                function () { return !s.closed && s.media === turn; }).then(function (r) {
                var text = APL.t("{server} is connected: what {user} was watching is in Up Next.", { server: r.name, user: r.user });
                if (s.media === turn) say(s, text);
                APL.toast(text, true);
            }, function (e) { if (s.media === turn) say(s, (e && e.message) || "?"); });
            return;
        }
        if (o.type === "keys") {
            var got = {}, n = 0;
            KEY_NAMES.forEach(function (k) {
                var v = String(o[k] || "").replace(/\s+/g, "");
                if (/^[A-Za-z0-9_-]{8,100}$/.test(v)) { got[k] = v; n++; }
            });
            if (!n) { say(s, APL.t("This doesn't look like a key.")); return; }
            saveKeys(got);
            say(s, APL.t("Saved: the Top Shelf uses it now."));
            return;
        }
        if (o.type === "restore" && o.copy && typeof o.copy.settings === "object") {
            var copy = o.copy;
            APL.alert.close();                // the panel and its page close (onClose), then the question
            APL.alert({ title: APL.t("Put This Copy Back?"),
                        message: APL.t("The settings of this screen are replaced by the ones of the copy from {date} ({screen}). The launcher then starts again.",
                                       { date: String(copy.made || "").slice(0, 10), screen: String(copy.from || "?").slice(0, 60) }),
                        buttons: [{ label: APL.t("Put It Back"), run: function () {
                                      var n = sys.restoreSettings(copy.settings);
                                      APL.toast(APL.t("{n} settings put back.", { n: n }), true);
                                      setTimeout(function () { global.location.reload(); }, 1500);
                                  } },
                                  { label: APL.t("Cancel") }] });
        }
    }

    /* Android keeps them in the app (Bridge.setKey); Samsung and LG on the screen, used before the package's own */
    function saveKeys(got) {
        var B = global.APLAndroid, K = global.APL_KEYS = global.APL_KEYS || {};
        if (B && B.setKey) {
            Object.keys(got).forEach(function (k) { B.setKey(k, got[k]); });
            if (APL.platform && APL.platform.applyKeys) APL.platform.applyKeys();
        } else {
            var typed = typedKeys();
            Object.keys(got).forEach(function (k) { typed[k] = got[k]; });
            sys.save(TYPED, typed);           // with the IndexedDB copy, so a screen cut at the wall keeps them
        }
        Object.keys(got).forEach(function (k) { K[k] = got[k]; });
        // The Top Shelf kept what it found without them (6 h): asked again with the new keys, as android.js does
        try {
            var del = [];
            for (var i = 0; i < global.localStorage.length; i++) {
                var name = global.localStorage.key(i);
                if (name && name.indexOf("apl.live.") === 0) del.push(name);
            }
            del.forEach(function (name) { global.localStorage.removeItem(name); });
        } catch (e) {}
    }

    APL.phone = { add: function (m) { more.push(m); }, available: function () { return !!transport(); }, open: open, close: close, typedKeys: typedKeys };
})(window);
