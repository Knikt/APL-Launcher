/* ============================================================
   iconpack.js - icons of one's own for many apps at once (2.1).

   Settings > Appearance > Styles > Icon Pack: a code to scan, then on the
   phone several pictures, or a zip of them. Each one goes to the app its file
   is named after ("netflix.png", "Prime Video.jpg", an app's id). They are
   listed first, on the Home Screen as they would be; one press keeps them, one
   press takes them away. Nothing is downloaded and no pack comes with the
   launcher: the pictures are the person's.

   Change Icon (hold OK on an app, appstyle.js) always comes first; an icon of
   the pack comes before the icon look (iconlook.js). With Supporter: without
   it the pack is kept and not shown.

   APL.iconPack.icon(app)      its picture, "" without one (launcher.js makeTile, APL.tileOf)
   APL.iconPack.cards(again)   its cards in the page of styles
   APL.iconPack.match(files, apps)   which file is for which app
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys;
    if (!APL.styles) return;
    var W = 500, H = 300, MAX = 80, BIG = 400000, KEY = "pack:";
    var urls = {}, tried = null;
    var T = function (s, o) { return APL.t(s, o); };

    function icon(app) {
        if (!app) return "";
        if (tried) return tried[app.id] || "";
        return urls[app.id] && APL.account.supporter() ? urls[app.id] : "";
    }

    /* ---------- a file's name and an app ---------- */
    function plain(s) {
        s = String(s || "").toLowerCase();
        try { s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); } catch (e) {}
        return s.replace(/\+/g, "plus").replace(/&/g, "and").replace(/[^a-z0-9]+/g, " ").trim();
    }
    var NOISE = /\b(icon|icons|logo|tile|app|apps|dark|light|tv|samsung|webos|tizen|android|banner|copy|\d+x|\d+x\d+)\b/g;
    function tight(s) { return s.replace(/ /g, ""); }
    function bare(s) { return tight(s.replace(NOISE, " ")); }
    /* 0: not this app. The id, then the name as it is, then without the words a file adds, then the start of one another */
    function score(file, app) {
        var f = plain(file), names = [app.name, app.realName].filter(Boolean).map(plain), best = 0;
        if (!f) return 0;
        if (tight(f) === tight(plain(app.id))) return 100;
        names.forEach(function (n) {
            var a = tight(f), b = tight(n), c = bare(f), d = bare(n), s = 0, few, many;
            if (!b) return;
            if (a === b) s = 90;
            else if (c && c === d) s = 80;
            else if (c && (c === b || a === d)) s = 78;
            else {
                few = c.length < d.length ? c : d; many = few === c ? d : c;
                if (few.length >= 4 && many.indexOf(few) === 0) s = 30 + Math.round(40 * few.length / many.length);
            }
            if (s > best) best = s;
        });
        return best;
    }
    function base(name) { return String(name || "").replace(/^.*[\/\\]/, "").replace(/\.[a-z0-9]{2,5}$/i, ""); }
    /* files: [{ name }] -> [{ file, app }], the surest pairs first; an app has one picture, a picture one app */
    function match(files, apps) {
        var pairs = [], usedF = {}, usedA = {}, out = [];
        files.forEach(function (f, i) { apps.forEach(function (a, j) { var s = score(base(f.name), a); if (s >= 55) pairs.push({ i: i, j: j, s: s }); }); });
        pairs.sort(function (a, b) { return b.s - a.s || a.i - b.i; }).forEach(function (p) {
            if (usedF[p.i] || usedA[p.j]) return;
            usedF[p.i] = usedA[p.j] = true;
            out.push({ file: files[p.i], app: apps[p.j], at: p.j });
        });
        return { pairs: out, others: files.filter(function (f, i) { return !usedF[i]; }) };
    }

    /* ---------- a picture, made a tile here ---------- */
    function tileOf(data) {
        if (!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+\/=]+$/.test(data) || data.length > BIG) return Promise.resolve(null);
        return APL.genArt.loadPicture(data).then(function (img) {
            var l = img && APL.iconLook.lay(img, W, H), light = 0, n = 0, x0 = W, y0 = H, x1 = 0, y1 = 0, out = 0, d, i, x, y, k, c;
            if (!l) return null;
            // a logo on nothing: a dark ground under a light one, a light ground under a dark one, and room around it
            d = l.x.getImageData(0, 0, W, H).data;
            for (y = 0; y < H; y += 2) for (x = 0; x < W; x += 2) {
                i = (y * W + x) * 4;
                if (d[i + 3] < 24) { out++; continue; }
                light += 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]; n++;
                if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
            }
            k = n ? Math.min(W * 0.76 / (x1 - x0 + 2), H * 0.68 / (y1 - y0 + 2)) : 1;
            if (n && out > (W * H / 4) * 0.08 && k < 1) {
                c = APL.iconLook.canvas(W, H);
                c.getContext("2d").drawImage(l.c, 0, 0);
                l.x.clearRect(0, 0, W, H);
                l.x.drawImage(c, W / 2 - (x0 + x1) / 2 * k, H / 2 - (y0 + y1) / 2 * k, W * k, H * k);
            }
            l.x.globalCompositeOperation = "destination-over";
            l.x.fillStyle = n && light / n < 90 ? "#f2f2f7" : "#1c1c1e";
            l.x.fillRect(0, 0, W, H);
            return new Promise(function (ok) { l.c.toBlob(function (b) { ok(b); }, "image/jpeg", 0.9); });
        }, function () { return null; });
    }

    /* ---------- the phone's page ---------- */
    var SCRIPT = [
        "var busy=false,MAX=", MAX, ";function fill(t,o){return t.replace(/\\{(\\w+)\\}/g,function(a,k){return o[k];});}",
        "function post(o,tries,then){var x=new XMLHttpRequest();x.open('POST',location.pathname.replace(/\\/$/,'')+'/send');x.setRequestHeader('Content-Type','application/json');x.timeout=30000;",
        "var again=function(){if(tries>40)then(false);else setTimeout(function(){post(o,tries+1,then);},700);};",
        "x.onload=function(){if(x.status==200)then(true);else if(x.status==429)again();else then(false);};x.onerror=x.ontimeout=function(){if(tries>4)then(false);else{tries+=8;again();}};x.send(JSON.stringify(o));}",
        // A picture no larger than a tile needs, with its transparency when it isn't too heavy
        "function small(blob,then){var u=URL.createObjectURL(blob),i=new Image();i.onerror=function(){URL.revokeObjectURL(u);then('');};i.onload=function(){var w=i.naturalWidth,h=i.naturalHeight,d='';",
        "try{var r=w/h,wide=r>1.35&&r<2.1,k=Math.min(1,wide?Math.max(500/w,300/h):Math.min(500/w,300/h)),c=document.createElement('canvas'),q;c.width=Math.max(1,Math.round(w*k));c.height=Math.max(1,Math.round(h*k));",
        "if(wide){c.width=Math.min(c.width,Math.round(c.height*5/3));c.height=Math.min(c.height,Math.round(c.width*3/5));}",
        "q=c.getContext('2d');q.imageSmoothingQuality='high';q.drawImage(i,(c.width-w*k)/2,(c.height-h*k)/2,w*k,h*k);d=c.toDataURL('image/png');",
        "if(d.length>190000){q.globalCompositeOperation='destination-over';q.fillStyle='#1c1c1e';q.fillRect(0,0,c.width,c.height);var v=0.9;do{d=c.toDataURL('image/jpeg',v);v-=0.12;}while(d.length>190000&&v>0.4);}}catch(e){d='';}",
        "URL.revokeObjectURL(u);then(d);};i.src=u;}",
        // A zip, read here: the list at its end, then each file, as it is or deflated
        "function unzip(buf,then,bad){var v=new DataView(buf),n=buf.byteLength,e=n-22,l=[],i,p,total;while(e>=0&&e>n-65558&&v.getUint32(e,true)!==0x06054b50)e--;",
        "if(e<0||v.getUint32(e,true)!==0x06054b50){bad();return;}total=v.getUint16(e+10,true);p=v.getUint32(e+16,true);",
        "try{for(i=0;i<total&&v.getUint32(p,true)===0x02014b50;i++){var nl=v.getUint16(p+28,true),name=new TextDecoder().decode(new Uint8Array(buf,p+46,nl)),o=v.getUint32(p+42,true),size=v.getUint32(p+20,true);",
        "if(/\\.(png|jpe?g|webp)$/i.test(name)&&!/(^|\\/)(\\.|__MACOSX)/.test(name)&&v.getUint32(p+24,true)<2e7)l.push({name:name,how:v.getUint16(p+10,true),at:o+30+v.getUint16(o+26,true)+v.getUint16(o+28,true),size:size});",
        "p+=46+nl+v.getUint16(p+30,true)+v.getUint16(p+32,true);}}catch(x){bad();return;}",
        "if(l.some(function(f){return f.how;})&&!('DecompressionStream' in window)){bad(X.texts.old);return;}",
        "then(l.map(function(f){return{name:f.name,blob:function(){var b=new Blob([new Uint8Array(buf,f.at,f.size)]);if(!f.how)return Promise.resolve(b);",
        "if(f.how!==8)return Promise.reject(new Error('zip'));return new Response(b.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();}};}));}",
        "function sendAll(l){var n=0,sent=0,bad=0,cut=l.length>MAX;l=l.slice(0,MAX);if(!l.length){say('packSt',X.texts.none,true);return;}busy=true;$('packPick').disabled=true;",
        "function end(t,w){busy=false;$('packPick').disabled=false;say('packSt',t,w);}",
        "(function next(){if(n>=l.length){if(!sent){end(X.texts.none,true);return;}post({type:'iconsEnd'},0,function(ok){end(ok?[X.texts.sent,bad?fill(X.texts.unread,{n:bad}):'',cut?fill(X.texts.cut,{n:MAX}):''].join(' ').trim():X.texts.failed,!ok);});return;}",
        "var f=l[n++];say('packSt',fill(X.texts.sending,{n:n,total:l.length}));f.blob().then(function(b){small(b,function(d){if(!d){bad++;next();return;}",
        "post({type:'icon',name:String(f.name).slice(-120),data:d,of:l.length},0,function(ok){if(!ok){end(X.texts.failed,true);return;}sent++;next();});});},function(){bad++;next();});})();}",
        "$('packPick').onclick=function(){$('packFiles').click();};",
        "$('packFiles').onchange=function(){var l=[].slice.call(this.files||[]),all=[],i=0;this.value='';if(!l.length||busy)return;say('packSt','');",
        "(function next(){if(i>=l.length){sendAll(all);return;}var f=l[i++];if(!/\\.zip$/i.test(f.name)&&!/zip/.test(f.type)){all.push({name:f.name,blob:function(){return Promise.resolve(f);}});next();return;}",
        "var r=new FileReader();r.onerror=function(){say('packSt',X.texts.zip,true);};r.onload=function(){unzip(r.result,function(z){all=all.concat(z);next();},function(t){say('packSt',t||X.texts.zip,true);});};r.readAsArrayBuffer(f);})();};",
        "window.onbeforeunload=function(){if(busy)return X.texts.failed;};"
    ].join("");

    function receive(then) {
        var got = [], waiting = Promise.resolve(), over = false;
        APL.phone.open({
            message: T("Scan the code with your phone, on the same network, then choose pictures named after their apps, or a zip of them."),
            texts: { sending: T("Sending picture {n} of {total}…"), none: T("No picture found: PNG or JPEG files, or a zip of them."), unread: T("Pictures that could not be read: {n}."),
                     cut: T("Only the first {n} were sent."), zip: T("This zip could not be read. Unzip it first, then choose the pictures."), old: T("This phone's browser cannot open a zip. Unzip it first, then choose the pictures.") },
            script: SCRIPT,
            html: function (esc) {
                return "<section><h2>" + esc(T("Icon Pack")) + "</h2><p>" + esc(T("Several pictures, or a zip of them. Each one goes to the app its file is named after: netflix.png, Prime Video.png. On an iPhone, choose them from Files, which keeps their names.")) + "</p>" +
                    '<button id="packPick">' + esc(T("Choose Pictures")) + '</button><input id="packFiles" type="file" accept="image/png,image/jpeg,image/webp,.zip,application/zip" multiple style="display:none"><div class="st" id="packSt"></div></section>';
            },
            handle: function (o, say) {
                if (over) return;
                if (APL.screensaver && APL.screensaver.touch) APL.screensaver.touch();          // somebody is there
                if (o.type === "icon" && typeof o.name === "string" && typeof o.data === "string") {
                    waiting = waiting.then(function () {
                        if (got.length >= MAX || over) return null;
                        return tileOf(o.data).then(function (b) {
                            if (b) got.push({ name: o.name.replace(/[\u0000-\u001f]/g, "").slice(0, 120), blob: b });
                            say(T("Pictures received: {n}", { n: got.length }));
                        });
                    });
                } else if (o.type === "iconsEnd") waiting.then(function () {
                    if (over || !got.length) { if (!over) say(T("The picture could not be read.")); return; }
                    over = true;
                    APL.phone.close();
                    then(got);
                });
            },
            closed: function () { over = true; }
        });
    }

    /* ---------- listed, then kept ---------- */
    function apps() { return APL.allApps().filter(function (a) { return !a.folder; }); }
    function free(map) { Object.keys(map || {}).forEach(function (k) { global.URL.revokeObjectURL(map[k]); }); }
    function review(files, again) {
        var r = match(files, apps()), look = {}, cards = [], extra = [];
        r.pairs.sort(function (a, b) { return a.at - b.at; });
        r.pairs.forEach(function (p) { look[p.app.id] = global.URL.createObjectURL(p.file.blob); });
        extra = r.others.map(function (f) { return global.URL.createObjectURL(f.blob); });
        tried = look;
        APL.reloadApps();
        function out() { tried = null; extra.forEach(function (u) { global.URL.revokeObjectURL(u); }); }
        function done() {
            out();
            keep(r.pairs, look);
            APL.toast(T("Icons changed: {n}", { n: r.pairs.length }));
            again();
        }
        if (r.pairs.length) cards.push({ name: T("Use These Icons"), icon: "check", run: function () { APL.account.need(T("Icon Pack"), done, function () { if (APL.account.supporter()) done(); }); } });
        r.pairs.forEach(function (p) { cards.push({ name: p.app.name, img: look[p.app.id], note: APL.appStyle.icon(p.app) ? T("This app keeps the icon chosen for it") : base(p.file.name) }); });
        r.others.forEach(function (f, i) { cards.push({ name: base(f.name), img: extra[i], dim: true, note: T("No app has this name") }); });
        APL.styles.show({ title: r.pairs.length ? T("Icons for your apps: {n} of {total}", { n: r.pairs.length, total: files.length }) : T("No picture is named after one of your apps"), cards: cards,
            back: function () { out(); free(look); APL.reloadApps(); again(); } });
    }
    function keep(pairs, look) {
        var old = urls;
        urls = look;
        APL.iconLook.store.clear(KEY, function () { pairs.forEach(function (p) { APL.iconLook.store.put(KEY + p.app.id, p.file.blob); }); });
        sys.setPref("iconPack", pairs.length);
        APL.reloadApps();
        free(old);
    }
    function remove(again) {
        var old = urls;
        urls = {};
        sys.setPref("iconPack", 0);
        APL.iconLook.store.clear(KEY, function () {});
        APL.reloadApps();
        free(old);
        APL.toast(T("The apps have their own icons again."));
        again();
    }
    function cards(again) {
        var l = [];
        if (APL.phone && APL.phone.available()) l.push({ name: T("Icon Pack"), icon: "phone", seen: null, note: T("Your own pictures for many apps at once, sent from your phone"), run: function () { receive(function (files) { if (APL.styles.isOpen()) review(files, again); }); } });
        if (Object.keys(urls).length) l.push({ name: T("Remove Icon Pack"), icon: "trash", seen: null, note: T("The apps take their own icons back"), run: function () { remove(again); } });
        return l;
    }

    // Kept ones, at the start: read only when there are some
    if (sys.pref("iconPack")) APL.iconLook.store.all(KEY, function (map) {
        Object.keys(map).forEach(function (k) { urls[k.slice(KEY.length)] = global.URL.createObjectURL(map[k]); });
        if (Object.keys(urls).length && APL.allApps && APL.allApps().length) APL.reloadApps();
    });
    APL.account.onChange(function () { if (Object.keys(urls).length && APL.allApps && APL.allApps().length) APL.reloadApps(); });

    APL.iconPack = { icon: icon, cards: cards, match: match, tileOf: tileOf, review: review };
})(window);
