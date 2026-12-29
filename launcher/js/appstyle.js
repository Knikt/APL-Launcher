/* ============================================================
   appstyle.js - your own name and your own icon for any app (2.0).

   Hold OK on an app: Rename and Change Icon (launcher.js openAppMenu).

   The name (setting appNames, { app id: name }) takes the place of the
   app's own everywhere it is shown; the app's own stays in app.realName,
   for what goes by it (artwork, order, TizenTube) and for Search, which
   finds both. An empty name gives the app its own back.

   The icon (setting appIcons, { app id: what to show }):
     images/...            a tile of the launcher's catalog (since 1.3)
     app:                  the app's own icon, as a tile
     ink:RRGGBB            the app's logo on a color
     text:RRGGBB:letters   letters or an emoji on a color
     photo:time            a picture sent from the phone (phone.js)
   What is drawn is 500x300 and kept in the page's own database (never in
   localStorage, which is small), next to what it was made from: lost, it is
   drawn again, except a photo, and the app then shows its own tile.

   Both are the screen's, not a profile's, as Change Icon always was: an app
   has one name in the house, and the one Alexa hears.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys;
    var READ = { willReadFrequently: true };        // read back at once: kept off the GPU (genart.js)
    var W = 500, H = 300, NAME_MAX = 24, TEXT_MAX = 10, PHOTO_MAX = 600000;
    var COLOURS = ["0a7aff", "5e5ce6", "a550dc", "f0386b", "e5352b", "f58a07",
                   "f7c600", "2fb350", "12a5a5", "1c1c1e", "8e8e93", "f2f2f7"];
    /* Drawn by the screen's own emoji font: nothing is shipped */
    var EMOJI = ["\ud83d\udcfa", "\ud83c\udfac", "\ud83c\udf7f", "\ud83c\udfb5", "\ud83c\udfae", "\u26bd",
                 "\ud83d\udcf0", "\ud83d\udcf7", "\u2b50", "\u2764\ufe0f"];
    var OWN_TILES = [
        { name: "TizenTube", tile: "images/tile-tizentube.png" },
        { name: "TizenBrew", tile: "images/tile-tizenbrew.png" },
        { name: "Internet", tile: "images/tile-internet.png" },
        { name: "Hot IPTV", tile: "images/tile-hotiptv.png" }
    ];

    function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
    function asset(p) { return global.APL_ASSET ? global.APL_ASSET(p) : p; }
    function el(tag, cls, text) {
        var e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text !== undefined) e.textContent = text;
        return e;
    }
    /* One app's entry of a { id: value } setting, written or taken out ("") */
    function put(key, id, value) {
        var was = sys.pref(key) || {}, next = {}, k;
        for (k in was) if (has(was, k) && k !== id) next[k] = was[k];
        if (value) next[id] = value;
        sys.setPref(key, next);
    }

    /* ---------- names ---------- */
    function applyNames(list) {
        var mine = sys.pref("appNames") || {};
        list.forEach(function (a) {
            if (a.folder) return;                                  // a folder has its own Rename (folders.js)
            if (a.realName === undefined) a.realName = a.name;
            a.name = has(mine, a.id) ? String(mine[a.id]) : a.realName;
            // Its name is all its drawn tile shows (genart.js): the new one there too
            if (a.madeTile && a.tileText !== "" && a.tileText !== a.name && (a.tileText || a.name !== a.realName)) APL.genArt.renamed(a);
        });
    }

    /* A line of text typed with the screen's keyboard (the same box as a profile's name). Also for the inputs and the
       buttons of the remote (sources.js, buttons.js); cancelled: called after Back, when something waits for the answer. */
    function ask(o, then, cancelled) {
        var box = el("div", "pprompt pprompt--solid"), inner = el("div", "pprompt__box"), input = el("input", "pprompt__input"), done = false;
        input.type = "text";
        input.maxLength = o.max;
        input.value = o.value || "";
        input.placeholder = o.placeholder || "";
        input.setAttribute("autocomplete", "off");
        input.setAttribute("spellcheck", "false");
        inner.appendChild(el("h2", "pprompt__title", o.title));
        inner.appendChild(input);
        if (o.note) inner.appendChild(el("p", "pprompt__hint", o.note));
        inner.appendChild(el("p", "pprompt__hint", APL.t("OK to confirm · Back to cancel")));
        box.appendChild(inner);
        document.body.appendChild(box);
        function finish(ok) {
            if (done) return;
            done = true;
            var v = input.value.replace(/\s+/g, " ").trim();
            box.parentNode.removeChild(box);
            if (ok) then(v); else if (cancelled) cancelled();
        }
        input.addEventListener("keydown", function (e) {
            // 65376 and 65385: Done and Cancel on Samsung's keyboard (as in search.js)
            if (e.keyCode === 13 || e.keyCode === 65376) { e.preventDefault(); e.stopPropagation(); finish(true); }
            else if (e.keyCode === 27 || e.keyCode === 10009 || e.keyCode === 65385) { e.preventDefault(); e.stopPropagation(); finish(false); }
        });
        // Android's keyboard can take the focus for a moment as it opens (android.js): only a lasting loss counts
        input.addEventListener("blur", function () { setTimeout(function () { if (document.activeElement !== input) finish(true); }, 300); });
        setTimeout(function () { input.focus(); try { input.select(); } catch (e) {} }, 50);
    }

    function rename(app) {
        var real = app.realName || app.name;
        ask({ title: APL.t("Name for “{app}”", { app: real }), value: app.name, placeholder: real, max: NAME_MAX,
              note: APL.t("Leave it empty to give the app its own name back.") }, function (name) {
            put("appNames", app.id, name === real ? "" : name);
            APL.reloadApps();
        });
    }

    /* ---------- the pictures that were drawn ---------- */
    var DB = "apl-icons", STORE = "pics";
    var made = {}, read = false, wanted = false, tried = {};

    function database(then) {
        var req;
        if (!global.indexedDB) { then(null); return; }
        try { req = global.indexedDB.open(DB, 1); } catch (e) { then(null); return; }
        req.onupgradeneeded = function () { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE); };
        req.onsuccess = function () { then(req.result); };
        req.onerror = function () { then(null); };
    }
    function keepPicture(id, pic) {
        database(function (db) {
            if (!db) return;
            try {
                var s = db.transaction(STORE, "readwrite").objectStore(STORE);
                if (pic) s.put(pic, id); else s["delete"](id);
            } catch (e) {}
        });
    }
    /* At start: every drawn picture at once, before the apps are listed most of the time. One the Home Screen
       asked for in the meantime: drawn again with it. */
    function restore() {
        var icons = sys.pref("appIcons") || {};
        function over() { read = true; if (wanted) APL.reloadApps(); }
        if (!Object.keys(icons).some(function (k) { return !/^images\//.test(icons[k]); })) { over(); return; }
        database(function (db) {
            if (!db) { over(); return; }
            var req, gone = [];
            try { req = db.transaction(STORE, "readonly").objectStore(STORE).openCursor(); } catch (e) { over(); return; }
            req.onsuccess = function () {
                var c = req.result;
                if (!c) { gone.forEach(function (id) { keepPicture(id, null); }); over(); return; }
                if (c.value && safe(c.value.url) && icons[c.key] === c.value.spec) { if (!made[c.key]) made[c.key] = c.value; }
                else gone.push(c.key);                             // an app back to its own icon, or to another one
                c["continue"]();
            };
            req.onerror = over;
        });
    }
    /* A drawn picture is a JPEG in the address itself: nothing else goes into a style */
    function safe(url) { return typeof url === "string" && /^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(url); }

    /* The address of the picture chosen for an app; "": its own tile. */
    function icon(app) {
        if (!app || app.folder) return "";
        var icons = sys.pref("appIcons") || {}, spec = has(icons, app.id) ? icons[app.id] : "";
        if (!spec || typeof spec !== "string") return "";
        if (/^images\/[\w\/.-]+$/.test(spec)) return asset(spec);
        var m = made[app.id];
        if (m && m.spec === spec) return m.url;
        if (spec.indexOf("text:") === 0) return (made[app.id] = { spec: spec, url: drawn(spec, null) }).url;
        if (!read) { wanted = true; return ""; }
        remake(app, spec);
        return "";
    }
    /* Settings put back on another screen (From Your Phone): its drawn pictures did not come with them */
    function remake(app, spec) {
        if (tried[app.id] === spec || !/^(app|ink):/.test(spec)) return;
        tried[app.id] = spec;
        setTimeout(function () {
            source(app, spec.indexOf("app:") === 0 ? "app" : "ink").then(function (src) {
                if (!src || (sys.pref("appIcons") || {})[app.id] !== spec) return;
                remember(app, spec, drawn(spec, src));
                APL.reloadApps();
            });
        }, 1500);
    }
    function remember(app, spec, url) {
        made[app.id] = { spec: spec, url: url };
        keepPicture(app.id, made[app.id]);
    }

    /* ---------- drawing ---------- */
    function rgb(hex) { var v = parseInt(hex, 16) || 0; return { r: v >> 16, g: (v >> 8) & 255, b: v & 255 }; }
    function css(c) { return "rgb(" + Math.round(c.r) + "," + Math.round(c.g) + "," + Math.round(c.b) + ")"; }
    function lum(c) { return 0.299 * c.r + 0.587 * c.g + 0.114 * c.b; }
    function parse(spec) {
        var m = /^(text|ink|app):([0-9a-f]{6})?:?([\s\S]*)$/.exec(spec);
        return m ? { kind: m[1], colour: m[2] || COLOURS[0], text: m[3] || "" } : null;
    }
    function fill(x, c) {
        var g = x.createLinearGradient(0, 0, W, H), up = lum(c) > 200 ? 0 : 12;       // as the launcher's own tiles (genart.js)
        g.addColorStop(0, css({ r: Math.min(255, c.r + up), g: Math.min(255, c.g + up), b: Math.min(255, c.b + up) }));
        g.addColorStop(1, css({ r: Math.max(0, c.r - 8), g: Math.max(0, c.g - 8), b: Math.max(0, c.b - 8) }));
        x.fillStyle = g;
        x.fillRect(0, 0, W, H);
    }
    function letters(x, text, c) {
        var size = 178, font = APL.genArt.fontName(), m, y = H / 2;
        x.font = "700 " + size + "px " + font;
        var tw = x.measureText(text).width;
        if (tw > 400) { size = Math.floor(size * 400 / tw); x.font = "700 " + size + "px " + font; }
        x.fillStyle = lum(c) > 170 ? "#1c1c1e" : "#fff";
        x.textAlign = "center";
        x.textBaseline = "alphabetic";
        m = x.measureText(text);
        // In the middle by what is really drawn: an emoji sits higher than a capital
        if (m.actualBoundingBoxAscent !== undefined) y += (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
        else y += size * 0.35;
        x.fillText(text, W / 2, y);
    }
    /* What a spec looks like, on a canvas of any size. src: the logo or the icon, from source(). */
    function paint(c, spec, src) {
        var x = c.getContext("2d", READ), p = parse(spec), base, s;
        x.setTransform(c.width / W, 0, 0, c.height / H, 0, 0);
        if (p.kind === "app") {
            // The icon's own background runs over the whole tile when it has one; otherwise the icon on a dark tile
            base = src.st.uniform ? src.st.edge : { r: 34, g: 35, b: 40 };
            if (!src.st.uniform) { fill(x, base); APL.genArt.drawLogo(x, src.st.transparent ? asCanvas(src.img) : { icon: src.img }, W / 2, H / 2, 372, 216); return; }
            x.fillStyle = css(base);
            x.fillRect(0, 0, W, H);
            s = H / src.img.naturalHeight;
            x.drawImage(src.img, (W - src.img.naturalWidth * s) / 2, 0, src.img.naturalWidth * s, H);
            return;
        }
        base = rgb(p.colour);
        fill(x, base);
        if (p.kind === "text") letters(x, p.text, base);
        else APL.genArt.drawLogo(x, src, W / 2, H / 2, 372, src.icon ? 216 : 178);
    }
    function asCanvas(img) {
        var c = document.createElement("canvas");
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        c.getContext("2d", READ).drawImage(img, 0, 0);
        return c;
    }
    function drawn(spec, src) {
        var c = document.createElement("canvas");
        c.width = W; c.height = H;
        paint(c, spec, src);
        return c.toDataURL("image/jpeg", 0.9);
    }
    /* What an app can be drawn from: "ink", its logo alone; "app", its icon. null: it has none that can be read. */
    function source(app, kind) {
        var art = APL.autoArt && APL.autoArt.known ? APL.autoArt.known(app.id) : null;
        var offline = sys.PREVIEW || !sys.pref("autoArt");
        var p;
        if (kind === "ink") p = APL.genArt.logoOf(app, art, offline);
        else {
            var url = (!offline && art && art.exact && art.icon) || app.icon;
            p = url ? APL.genArt.loadPicture(url).then(function (img) { return img ? { img: img, st: APL.genArt.study(img) } : null; }) : Promise.resolve(null);
        }
        return p.catch(function () { return null; });
    }
    /* A screen without color emoji would show empty boxes */
    var emojiSeen;
    function hasEmoji() {
        if (emojiSeen !== undefined) return emojiSeen;
        emojiSeen = false;
        try {
            var c = document.createElement("canvas"), x = c.getContext("2d", READ), d, i;
            c.width = c.height = 24;
            x.font = "20px sans-serif";
            x.fillStyle = "#000";
            x.fillText(EMOJI[1], 0, 20);
            d = x.getImageData(0, 0, 24, 24).data;
            for (i = 0; i < d.length; i += 4) if (d[i + 3] > 80 && Math.max(d[i], d[i + 1], d[i + 2]) > 60) { emojiSeen = true; break; }
        } catch (e) {}
        return emojiSeen;
    }

    /* ---------- Change Icon ---------- */
    function catalogTiles() {
        var seen = {}, list = [];
        (global.APL_CATALOG || []).concat(OWN_TILES).forEach(function (c) {
            if (!c.tile || seen[c.tile]) return;
            seen[c.tile] = true;
            list.push({ name: APL.t(c.name || c.key || ""), tile: c.tile });          // Settings: Réglages in French
        });
        return list.sort(function (a, b) { return a.name.localeCompare(b.name, APL.locale, { sensitivity: "base" }); });
    }
    /* The app's own tile, as the Home Screen draws it without a choice; width: of the box it goes in */
    function original(box, app, width) {
        if (app.tile) { box.style.background = "#111 center / cover no-repeat url('" + app.tile + "')"; return; }
        var t = el("div", "istyle__own"), img;
        t.style.transform = "scale(" + width / 250 + ")";          // the Home Screen's own size, 250 x 150
        if (app.tileHtml) t.innerHTML = app.tileHtml;
        else if (app.icon) { img = el("img"); img.alt = ""; img.src = app.icon; t.appendChild(img); }
        else { t.style.background = app.accent || "#2a2a2e"; t.appendChild(el("div", "tile__letter", (app.name || "?").trim().charAt(0).toUpperCase())); }
        box.appendChild(t);
    }

    function chooseIcon(app) {
        var icons = sys.pref("appIcons") || {}, now = has(icons, app.id) ? String(icons[app.id]) : "";
        var root = el("section", "istyle"), left = el("div", "istyle__left"), tile = el("div", "istyle__tile"), list = el("div", "istyle__list"), wrap = el("div", "istyle__wrap");
        var src = { ink: undefined, app: undefined };              // undefined: being read
        var page = "main", mainAt = 0, items = [], listY = 0, closed = false, nav;
        left.appendChild(el("h2", "istyle__title", APL.t("Icon for “{app}”", { app: app.name })));
        left.appendChild(tile);
        left.appendChild(el("div", "istyle__name", app.name));
        left.appendChild(el("p", "istyle__hint", APL.t("OK to confirm · Back to cancel")));
        wrap.appendChild(list);
        root.appendChild(left);
        root.appendChild(wrap);

        /* What an item shows, in its own small box or in the large one */
        function show(box, it, width) {
            box.innerHTML = "";
            box.style.background = "";
            var spec = it.spec, kind = (spec || "").split(":")[0], c;
            if (it.glyph) { box.innerHTML = APL.icon(it.glyph, Math.round(width * 0.22), 1.6); return; }
            if (!spec) { original(box, app, width); return; }
            if (kind.indexOf("images/") === 0) { box.style.background = "#111 center / cover no-repeat url('" + asset(spec) + "')"; return; }
            if (kind === "photo") { box.style.background = "#111 center / cover no-repeat url('" + icon(app) + "')"; return; }
            if (kind !== "text" && !src[kind]) return;             // not read yet: drawn once it is
            c = document.createElement("canvas");
            c.width = width === W ? W : 372; c.height = Math.round(c.width * 0.6);
            try { paint(c, spec, src[kind]); } catch (e) { return; }
            box.appendChild(c);
        }
        function add(parent, it) {
            var e = el("div", "istyle__item" + (it.spec !== undefined && it.spec === now ? " is-current" : ""));
            var art = el("div", "istyle__art");
            it.el = e;
            it.art = art;
            show(art, it, 248);
            e.appendChild(art);
            if (it.name) e.appendChild(el("div", "istyle__caption", it.name));
            parent.appendChild(e);
            items.push(it);
        }
        function section(title, its) {
            if (!its.length) return;
            var grid = el("div", "istyle__grid");
            list.appendChild(el("div", "istyle__head", title));
            its.forEach(function (it) { add(grid, it); });
            list.appendChild(grid);
        }
        function colourOf(kind) { var p = parse(now); return p && p.kind === kind ? p.colour : COLOURS[0]; }

        function render(which, at) {
            var i;
            page = which.kind ? "colour" : "main";
            list.innerHTML = "";
            items = [];
            listY = 0;
            if (which.kind) {
                section(APL.t("Color"), COLOURS.map(function (c) { return { spec: which.kind + ":" + c + (which.text ? ":" + which.text : "") }; }));
                at = COLOURS.indexOf(colourOf(which.kind));
            } else {
                var first = (app.name || "?").trim().charAt(0).toUpperCase(), text = "text:" + colourOf("text") + ":";
                section(APL.t("This App"), [
                    { spec: "", name: APL.t("Use Original") },
                    src.app === null || (!app.tile && !app.tileHtml) ? null : { spec: "app:", name: APL.t("App Icon") },
                    src.ink === null ? null : { spec: "ink:" + colourOf("ink"), name: APL.t("Logo on a Color"), kind: "ink" },
                    now.indexOf("photo:") === 0 ? { spec: now, name: APL.t("Your Picture") } : null,
                    APL.phone && APL.phone.available && APL.phone.available() ? { glyph: "phone", name: APL.t("From Your Phone"), run: fromPhone } : null
                ].filter(Boolean));
                section(hasEmoji() ? APL.t("Letters and Emoji") : APL.t("Letters"), [
                    { spec: text + first, kind: "text", text: first },
                    { glyph: "pencil", name: "", run: write }
                ].concat(hasEmoji() ? EMOJI.map(function (e) { return { spec: text + e, kind: "text", text: e }; }) : []));
                section(APL.t("All Icons"), catalogTiles().map(function (c) { return { spec: c.tile, name: c.name }; }));
                if (at === undefined) for (i = at = 0; i < items.length; i++) if (items[i].spec === now) { at = i; break; }
            }
            nav.setTiles(items.map(function (it) { return it.el; }));
            nav.focus(Math.max(0, Math.min(at || 0, items.length - 1)));
        }
        function onFocus(i, e) {
            var it = items[i], top, view = 1080;
            if (!it) return;
            if (page === "main") mainAt = i;
            // The large tile is the app as it will be: a glyph (the phone, the pencil) leaves it as it is
            if (!it.glyph) show(tile, it, W);
            // The row stays whole on the screen, with its heading when it is a section's first row
            top = e.offsetTop;
            if (top + listY < 150) listY = 150 - top;
            else if (top + e.offsetHeight + listY > view - 70) listY = view - 70 - top - e.offsetHeight;
            if (listY > 0) listY = 0;
            list.style.transform = "translateY(" + listY + "px)";
        }
        function pick(i) {
            var it = items[i];
            if (it.run) { it.run(); return; }
            if (page === "main" && it.kind) {
                if (it.kind === "ink" && !src.ink) return;         // its logo is still being read
                render({ kind: it.kind, text: it.text });
                return;
            }
            apply(it.spec);
        }
        function apply(spec, url) {
            var kind = spec.split(":")[0];
            if (/^(text|ink|app)$/.test(kind)) {
                if (kind !== "text" && !src[kind]) return;
                try { url = drawn(spec, src[kind]); } catch (e) { APL.toast(APL.t("The picture could not be read.")); return; }
            }
            if (url) remember(app, spec, url);
            else if (made[app.id]) { delete made[app.id]; keepPicture(app.id, null); }
            put("appIcons", app.id, spec);
            close();
            APL.reloadApps();
        }
        function back() { if (page === "colour") render({}, mainAt); else close(); }
        function close() {
            if (closed) return;
            closed = true;
            APL.popNav(nav);
            if (root.parentNode) root.parentNode.removeChild(root);
        }
        function write() {
            ask({ title: APL.t("Letters or an Emoji"), value: "", max: TEXT_MAX }, function (v) {
                if (v && !closed) render({ kind: "text", text: v });
            });
        }
        /* A picture of the phone's: its page crops it to a tile before sending it (phone.js), so nothing big travels */
        function fromPhone() {
            root.classList.add("is-under");                        // the code is easier to read without the sheet behind it
            APL.phone.open(photoPage(app, function (url) { apply("photo:" + Date.now(), url); },
                                     function () { root.classList.remove("is-under"); }));
        }

        nav = new APL.Nav({ onFocus: onFocus, onSelect: pick, onBack: back });
        document.body.appendChild(root);
        render({});
        APL.pushNav(nav);
        ["app", "ink"].forEach(function (kind) {
            source(app, kind).then(function (got) {
                src[kind] = got;
                if (closed || page !== "main") return;
                if (!got) { render({}, mainAt); return; }          // that choice leaves
                items.forEach(function (it, i) {
                    if (!it.spec || it.spec.indexOf(kind + ":") !== 0) return;
                    show(it.art, it, 248);
                    if (i === nav.index) show(tile, it, W);
                });
            });
        });
    }

    /* ---------- the phone's page for one picture ---------- */
    var PHOTO_SCRIPT = [
        "var shot='',c=$('shot'),q=c.getContext('2d');",
        "$('photoPick').onclick=function(){$('photo').click();};",
        "$('photo').onchange=function(){var f=this.files&&this.files[0];this.value='';if(!f)return;var u=URL.createObjectURL(f),i=new Image();",
        "i.onload=function(){var s=Math.max(500/i.naturalWidth,300/i.naturalHeight),w=i.naturalWidth*s,h=i.naturalHeight*s;q.fillStyle='#111';q.fillRect(0,0,500,300);",
        "q.imageSmoothingQuality='high';q.drawImage(i,(500-w)/2,(300-h)/2,w,h);URL.revokeObjectURL(u);shot=c.toDataURL('image/jpeg',0.88);c.style.display='block';$('photoSend').style.display='';say('photoSt','');};",
        "i.onerror=function(){say('photoSt',X.texts.photo,true);};i.src=u;};",
        "$('photoSend').onclick=function(){if(shot)send({type:'photo',data:shot},'photoSt');};"
    ].join("");
    function photoPage(app, got, closed) {
        return {
            message: APL.t("Scan the code with your phone's camera, on the same network as the screen, and choose a picture for “{app}”.", { app: app.name }),
            texts: { photo: APL.t("The picture could not be read.") },
            script: PHOTO_SCRIPT,
            html: function (esc) {
                return "<section><h2>" + esc(APL.t("Icon for “{app}”", { app: app.name })) + "</h2><p>" + esc(APL.t("Choose a picture: it is cropped to the shape of a tile.")) + "</p>" +
                    '<canvas id="shot" width="500" height="300" style="display:none;width:100%;border-radius:14px"></canvas>' +
                    '<button class="alt" id="photoPick">' + esc(APL.t("Choose a Picture")) + '</button><button id="photoSend" style="display:none">' + esc(APL.t("Send to the Screen")) + "</button>" +
                    '<input id="photo" type="file" accept="image/*" style="display:none"><div class="st" id="photoSt"></div></section>';
            },
            handle: function (o, say) {
                if (o.type !== "photo" || !safe(o.data) || o.data.length > PHOTO_MAX) { say(APL.t("The picture could not be read.")); return; }
                // Drawn again here: what is kept is this screen's own JPEG, at the size of a tile
                APL.genArt.loadPicture(o.data).then(function (img) {
                    if (!img) { say(APL.t("The picture could not be read.")); return; }
                    var c = document.createElement("canvas"), url;
                    c.width = W; c.height = H;
                    c.getContext("2d", READ).drawImage(img, 0, 0, W, H);
                    url = c.toDataURL("image/jpeg", 0.88);
                    APL.phone.close();
                    got(url);
                });
            },
            closed: closed
        };
    }

    restore();

    APL.appStyle = { applyNames: applyNames, rename: rename, ask: ask, icon: icon, chooseIcon: chooseIcon };
    /* The picture a tile shows: the chosen one, else the app's own (folders.js, profiles.js, switcher.js) */
    APL.tileOf = function (app) { return icon(app) || (app && APL.iconPack && APL.iconPack.icon(app)) || (app && app.tile); };
})(window);
