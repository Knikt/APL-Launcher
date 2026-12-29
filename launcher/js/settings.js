/* ============================================================
   settings.js — the Settings app, Apple TV–style split view:
   large icon on the left (+ description of the selected row),
   list on the right, selected row in white, values on the right.
   OK enters a submenu / changes a value; Back goes up a level.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys;
    var root, titleEl, cardEl, descEl, pathEl, listEl, wrapEl, nav;
    var levels = [];
    var listY = 0;
    var isOpen = false;
    /* LG: the focused row's white plate is one layer that slides from row to row (launcher.css .srow__plate),
       as on tvOS. A row turning white repainted its whole layer on every frame of the change. */
    var PLATE = !!(APL.platform && APL.platform.focusLayers), plate = null;

    function el(tag, cls, html) {
        var e = document.createElement(tag);
        if (cls) e.className = cls;
        if (html !== undefined) e.innerHTML = html;
        return e;
    }

    function buildDom() {
        root = el("section", "settings");
        root.appendChild(el("div", "settings__bg"));
        titleEl = el("h1", "settings__title");
        var hero = el("div", "settings__hero");
        cardEl = el("div", "settings__card");
        descEl = el("p", "settings__desc");
        pathEl = el("p", "settings__path");
        hero.appendChild(cardEl); hero.appendChild(descEl); hero.appendChild(pathEl);
        var wrap = wrapEl = el("div", "settings__listwrap");
        listEl = el("div", "settings__list");
        wrap.appendChild(listEl);
        root.appendChild(titleEl); root.appendChild(hero); root.appendChild(wrap);
        document.body.appendChild(root);

        nav = new APL.Nav({
            onFocus: onFocus,
            onSelect: onSelect,
            onBack: back,
            onKey: onKey
        });
    }

    function cur() { return levels[levels.length - 1]; }
    /* The screen takes a moment to answer, and Back or a second OK comes before it: what an answer opens or closes
       is only for the page that asked, while it is still the one shown. */
    function samePage() {
        var L = cur();
        return function () { return isOpen && cur() === L; };
    }

    /* ---------- values shown on the right ---------- */
    function onOff(v) { return v ? APL.t("On") : APL.t("Off"); }

    /* Without Vetro on the screen (sys.noVetro), the screen's own settings and what closes apps can't work:
       their rows say so instead of "Unavailable" a minute later, or a switch that does nothing. */
    var VETRO_TYPES = { tv: true, tvmode: true, game: true, native: true, service: true };
    function needsVetro(item) { return !!item && sys.noVetro() && (VETRO_TYPES[item.type] || item.vetro === true); }

    /* A choice's values: a list, or a function for a list that changes (the wallpapers, with the user's own) */
    function optionsOf(item) { return typeof item.options === "function" ? item.options() : item.options; }
    /* A value that comes from elsewhere (the network's name, a device's, a picture's on a USB stick) is text: read as
       a page, "Tom <3" lost its end, and a name could run code in a page that gives orders to the screen as root. */
    function plain(v) { return String(v === undefined || v === null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;"); }
    function valueHtml(item) {
        switch (item.type) {
            case "info":
                var got = item.get();
                return got && typeof got.then === "function" ? got.then(plain) : plain(got);
            case "toggle": return onOff(sys.pref(item.key));
            case "pick":
                if (item.shown) return plain(item.shown());                                    // (2.1) more than the choice's name: which albums (familyalbum.js)
                var now = item.get();
                return plain((item.options.filter(function (o) { return o[0] === now; })[0] || ["", now])[1]);
            case "choice":
                var v = sys.pref(item.key), options = optionsOf(item);
                for (var i = 0; i < options.length; i++) if (options[i][0] === v) return plain(options[i][1]);
                return plain(v);
            case "volume":
                var vol = sys.audio.getVolume();
                return '<span class="srow__bar"><i style="width:' + vol + '%"></i></span>' + vol;
            case "mute": return onOff(sys.audio.isMute());
            case "hide": return (sys.pref("hiddenApps").indexOf(item.id) === -1) ? APL.t("Visible") : APL.t("Hidden");
            case "tvmode":
                return sys.tvItem("pictureMode").then(function (it) { return it ? sys.pictureModeName(it.value) : APL.t("Unavailable"); },
                                                      function () { return APL.t("Unavailable"); });
            case "game":
                return sys.game.get().then(function (g) { return onOff(g.on); }, function () { return APL.t("Unavailable"); });
            case "flag": return sys.pref("aerialHidden").indexOf(item.token) === -1 ? APL.t("Show") : APL.t("Hide");
            case "dynamic": return item.get ? plain(item.get()) : "";
            case "service": return APL.services.isCut(item.group) ? APL.t("Blocked") : APL.t("Active");
            case "action": return item.art || (item.get ? plain(item.get()) : "");           // (2.0) buttons.js; (2.1) art: a drawing of ours (scenepages.js)
            case "option": case "check":                                                   // (2.1) "Supporter" on the right (saverchoice.js)
                return item.note ? plain(typeof item.note === "function" ? item.note() : item.note) : "";
            case "native":
                return sys.native.get(item.id).then(function (n) { return nativeText(item, n); }, function () { return APL.t("Unavailable"); });
            default: return "";
        }
    }

    /* Screen setting: a slider, or the list of its values. */
    function nativeText(item, n) {
        if (item.options) {
            for (var i = 0; i < item.options.length; i++) if (item.options[i][0] === n) return item.options[i][1];
            return String(n);
        }
        var d = sys.native.info(item.id);
        var pct = Math.round(100 * (n - d.min) / Math.max(1, d.max - d.min));
        return '<span class="srow__bar"><i style="width:' + pct + '%"></i></span>' + (item.format ? item.format(n) : n);
    }
    function nativeChoice(item, row) {
        var L = cur(), here = samePage();
        sys.native.get(item.id).then(function (n) {
            // Two values: OK switches straight from one to the other
            if (item.options.length === 2) {
                var next = item.options[0][0] === n ? item.options[1] : item.options[0];
                // The other screen settings of the menu too: one switch can change another (Start on APL Launcher, Autorun)
                var slot = row.querySelector(".srow__value");
                if (slot) slot.textContent = "…";                         // the screen is being asked: shown at once
                // Any failure says so, even one thrown before the write starts: "…" must never stay on its own
                Promise.resolve().then(function () { return sys.native.set(item.id, next[0]); })
                    .then(function () { refreshNativeRows(row); },
                          function (e) { APL.toast((e && e.message) || APL.t("The screen refused this setting for now")); refreshNativeRows(row); });
                return;
            }
            if (!here()) return;
            var at = 0;
            var opts = item.options.map(function (o, k) {
                if (o[0] === n) at = k;
                return { type: "nativeoption", id: item.id, label: o[1], v: o[0], selected: o[0] === n, desc: item.desc };
            });
            levels.push({ node: { label: item.label, icon: L.node.icon, children: opts }, index: at });
            render("fwd");
        }, function (e) { APL.toast(e.message); });
    }
    /* Slider: the value shown changes right away, the write goes out after the last key press. Each slider has its
       own wait (moving on to the next one at once left the first one shown changed, never written) and writes one
       value at a time: the read back of the first met the second, and said the screen had refused it. */
    function nativeWrite(item, row) {
        clearTimeout(item._timer);
        item._timer = setTimeout(function go() {
            if (item._value === undefined) return;                  // refused meanwhile: the screen's value is shown again
            if (item._writing) { item._timer = setTimeout(go, 150); return; }
            item._writing = true;
            sys.native.set(item.id, item._value).then(function () { item._writing = false; }, function (e) {
                item._writing = false;
                APL.toast(e.message);
                item._value = undefined;
                fillValue(row);
            });
        }, 350);
    }
    function nativeSlide(item, row, direction) {
        var d = sys.native.info(item.id), slot = row.querySelector(".srow__value");
        function step(steps) {
            item._value = Math.max(d.min, Math.min(d.max, item._value + steps * (d.step || 1)));
            slot.innerHTML = nativeText(item, item._value);
            nativeWrite(item, row);
        }
        if (item._value !== undefined) { step(direction); return; }
        // Value not read yet: key presses add up while waiting for the screen's answer
        item._steps = (item._steps || 0) + direction;
        if (item._reading) return;
        item._reading = true;
        sys.native.get(item.id).then(function (v) {
            var steps = item._steps;
            item._reading = false;
            item._steps = 0;
            item._value = v;
            step(steps);
        }, function (e) { item._reading = false; item._steps = 0; APL.toast(e.message); });
    }

    function accessory(item) {
        if (needsVetro(item)) return "";
        if (item.type === "menu" || item.type === "choice" || (item.type === "pick" && item.options.length > 2) || item.type === "tvmode" || item.type === "dynamic" || (item.type === "native" && item.options && item.options.length > 2)) return APL.icon("chevron", 26, 2.4);
        if (item.type === "nativeoption" && item.selected) return APL.icon("check", 28, 2.6);
        if (item.type === "check") return item.get() ? APL.icon("check", 28, 2.6) : "";     // (2.0) on or off by a tick: long lists (today.js)
        // (2.0) An action that opens a page, or the one chosen among others (buttons.js)
        if (item.type === "action" && (item.next || item.selected)) return item.next ? APL.icon("chevron", 26, 2.4) : APL.icon("check", 28, 2.6);
        if (item.type === "samsung") return APL.icon("external", 24, 2);
        if ((item.type === "option" || item.type === "tvoption") && item.selected) return APL.icon("check", 28, 2.6);
        return "";
    }

    function tvHtml(item, v) {
        if (v === null || v === undefined) return APL.t("Unavailable");
        var it = item._meta || { min: 0, max: 50 };
        var pct = Math.round(100 * (v - it.min) / Math.max(1, it.max - it.min));
        return '<span class="srow__bar"><i style="width:' + pct + '%"></i></span>' + v;
    }

    function fillValue(row) {
        var item = row._item;
        if (needsVetro(item)) { row.querySelector(".srow__value").textContent = APL.t("Needs Vetro"); return; }
        if (item.type === "tv") {
            var slot0 = row.querySelector(".srow__value");
            slot0.textContent = "…";
            sys.tvItem(item.id).then(function (it) {
                item._meta = it;
                slot0.innerHTML = tvHtml(item, it ? (it.target !== undefined ? it.target : it.value) : null);
            }, function () { slot0.textContent = APL.t("Unavailable"); });
            return;
        }
        var v = valueHtml(item);
        var slot = row.querySelector(".srow__value");
        if (v && typeof v.then === "function") {
            slot.textContent = "…";
            v.then(function (txt) {
                slot.innerHTML = txt;
                if (nav && nav.current() === row) describe(row);      // arrived while the row is selected
            });
        } else {
            slot.innerHTML = v === undefined || v === null ? "" : v;
        }
    }

    function makeRow(item) {
        var row = el("div", "srow" + (item.type === "info" ? " srow--info" : ""));
        row._item = item;
        row.appendChild(el("span", "srow__label", ""));
        row.firstChild.textContent = item.label;
        if (item.sub) twoLines(row, item);
        row.appendChild(el("span", "srow__value"));
        row.appendChild(el("span", "srow__acc", accessory(item)));
        fillValue(row);
        return row;
    }

    /* (2.1) A row with a small second line, and an app's picture before it (subscriptions.js) */
    function twoLines(row, item) {
        var box = el("span", "srow__two"), pic;
        row.classList.add("srow--two");
        if (item.pic) {
            pic = el("i", "srow__pic");
            pic.style.backgroundImage = "url('" + String(item.pic).replace(/'/g, "%27").replace(/[\r\n\\]/g, "") + "')";
            row.insertBefore(pic, row.firstChild);
        }
        row.insertBefore(box, row.querySelector(".srow__label"));
        box.appendChild(box.nextSibling);
        box.appendChild(el("span", "srow__sub"));
        box.lastChild.textContent = item.sub();
    }

    function render(enterDir) {
        var L = cur(), node = L.node;
        titleEl.textContent = node.label;
        // Top level of Settings: Apple's large Settings icon, as on tvOS.
        var top = levels.length === 1 && !L.page;
        if (top) {
            // Apple's real Settings icon (fallback: the drawn version)
            var src = global.APL_ASSET ? global.APL_ASSET("images/settings-icon.png") : "images/settings-icon.png";
            cardEl.innerHTML = '<img class="settings__appicon" alt="" src="' + src + '">';
            cardEl.firstChild.onerror = function () { cardEl.innerHTML = APL.settingsArt(430); };
        } else {
            cardEl.innerHTML = APL.icon(node.icon || "gear", 250, 1.3);
        }
        cardEl.classList.toggle("is-app", top);
        listEl.innerHTML = "";
        listY = 0;
        listEl.style.transform = "translateY(0)";
        if (PLATE) { plate = el("i", "srow__plate"); listEl.appendChild(plate); }
        // Section titles ("VIDEO", "AUDIO"…): shown, never selectable
        var rows = [];
        node.children.forEach(function (item) {
            if (item.when && !item.when()) return;             // (2.1) a row for one choice only (saverchoice.js)
            if (item.type === "section") {
                var h = el("div", "srow__section");
                h.textContent = item.label;
                listEl.appendChild(h);
                return;
            }
            var r = makeRow(item);
            listEl.appendChild(r);
            rows.push(r);
        });
        // Entry animation on the container: the list keeps its own
        // transform for scrolling (otherwise the animation blocks it).
        if (enterDir) {
            wrapEl.classList.remove("is-enter-fwd", "is-enter-back");
            void wrapEl.offsetWidth;
            wrapEl.classList.add(enterDir === "back" ? "is-enter-back" : "is-enter-fwd");
        }
        var want = L.index || 0;        // setTiles refocuses the 1st row: keep the position we want
        nav.setTiles(rows);
        nav.focus(Math.min(want, rows.length - 1));
    }

    /* ---------- focus ---------- */
    function ensureVisible(row) {
        // Margins to stay out of the list's top / bottom fade zones.
        var view = 880, top = row.offsetTop, h = row.offsetHeight;
        if (top + listY < 30) listY = -top + 30;
        else if (top + h + listY > view - 80) listY = view - 80 - top - h;
        listEl.style.transform = "translateY(" + listY + "px)";
    }

    /* The plate under the focused row: in place at once the first time, then sliding */
    function placePlate(row) {
        if (!plate || plate.parentNode !== listEl) return;
        var first = !plate.classList.contains("is-on");
        if (first) plate.style.transition = "none";
        plate.style.height = row.offsetHeight + "px";
        // the row's place in the list (the list, being moved by a transform, is the row's offset parent in Chromium)
        var y = row.offsetParent === listEl ? row.offsetTop : row.offsetTop - listEl.offsetTop;
        plate.style.transform = "translate3d(0," + y + "px,0) scale(1.04)";
        if (first) { void plate.offsetWidth; plate.style.transition = ""; plate.classList.add("is-on"); }
    }

    function onFocus(i, row) {
        cur().index = i;
        ensureVisible(row);
        placePlate(row);
        describe(row);
        pathEl.style.display = "none";
    }

    /* The row's description, under the big icon. An information row whose value the column cuts
       (Link to Vetro and its reason, a long model name) also shows the whole value there: the column
       stops at 380 px, and "Bridge: Vetro refused (450 ms, …" hid the reason (Reddit, S95C). */
    function describe(row) {
        var item = row._item, slot = row.querySelector(".srow__value");
        descEl.textContent = item.desc || "";
        // (2.1) By its length, never measured: the longest ones ran to the edge of the screen in most languages
        var n = descEl.textContent.length;
        descEl.classList.toggle("is-long", n >= 230);
        descEl.classList.toggle("is-longer", n >= 310);
        if (item.type !== "info" || !slot || slot.scrollWidth <= slot.clientWidth + 1) return;
        var full = el("span", "settings__full");
        full.textContent = slot.textContent;
        descEl.appendChild(full);
    }

    function refreshRow(row) {
        var sub = row.querySelector(".srow__sub");
        fillValue(row); row.querySelector(".srow__acc").innerHTML = accessory(row._item);
        if (sub && row._item.sub) sub.textContent = row._item.sub();
    }
    function refreshNativeRows(row) {
        var rows = row.parentNode ? row.parentNode.children : [row];
        for (var i = 0; i < rows.length; i++) if (rows[i]._item && rows[i]._item.type === "native") refreshRow(rows[i]);
    }

    function onSelect(i, row) {
        var item = row._item, L = cur();
        if (needsVetro(item)) { APL.toast(APL.t("This needs Vetro, which isn't on this screen.")); return; }
        switch (item.type) {
            case "menu":
                L.index = i;
                levels.push({ node: item, index: 0 });
                render("fwd");
                break;
            case "choice":
                L.index = i;
                var sel = sys.pref(item.key), selIndex = 0;
                var opts = optionsOf(item).map(function (o, k) {
                    if (o[0] === sel) selIndex = k;
                    return { type: "option", label: o[1], v: o[0], key: item.key, apply: item.apply, selected: o[0] === sel, desc: item.desc, asks: item.asks, note: o[2] };
                });
                levels.push({ node: { label: item.label, icon: L.node.icon, children: opts }, index: selIndex });
                render("fwd");
                break;
            case "option":
                if (item.pick) {
                    var kept = samePage();
                    item.pick(item.v, function () { if (kept()) back(); });
                    break;
                }
                if (!item.asks) sys.setPref(item.key, item.v);            // 2.0: My Photos as the wallpaper, with none yet, is refused
                if (item.apply) item.apply(item.v);
                back();
                break;
            /* (2.0) A value kept elsewhere than in the preferences (pin.js, screentime.js): get(), and set(value, done),
               which may ask a PIN first. Two values: OK goes from one to the other. */
            case "pick":
                L.index = i;
                var has = item.get(), hasAt = 0;
                if (item.options.length === 2) {
                    item.set(item.options[item.options[0][0] === has ? 1 : 0][0], function () { refreshRow(row); });
                    break;
                }
                var picks = item.options.map(function (o, k) {
                    if (o[0] === has) hasAt = k;
                    return { type: "option", label: o[1], v: o[0], pick: item.set, selected: o[0] === has, note: o[2], desc: o[3] || item.desc };
                });
                levels.push({ node: { label: item.label, icon: L.node.icon, children: picks }, index: hasAt });
                render("fwd");
                break;
            case "toggle":
                sys.setPref(item.key, !sys.pref(item.key));
                refreshRow(row);
                break;
            case "check":
                item.set(!item.get());
                refreshAll();                                    // one of a few: the tick leaves the others
                break;
            case "flag":
                var off = sys.pref("aerialHidden").slice(), at = off.indexOf(item.token);
                if (at === -1) off.push(item.token); else off.splice(at, 1);
                sys.setPref("aerialHidden", off);
                refreshRow(row);
                break;
            case "mute":
                sys.audio.setMute(!sys.audio.isMute());
                refreshRow(row);
                break;
            case "hide":
                var hidden = sys.pref("hiddenApps").slice();
                var k = hidden.indexOf(item.id);
                if (k === -1) hidden.push(item.id); else hidden.splice(k, 1);
                sys.setPref("hiddenApps", hidden);
                refreshRow(row);
                if (APL.reloadApps) APL.reloadApps();
                break;
            case "samsung":
                sys.openSamsungSettings().catch(function (e) { APL.toast(e.message); });
                break;
            /* A page whose rows are read when it opens (the pictures of a USB stick): load() gives its rows,
               or fails with the sentence to show */
            case "dynamic":
                L.index = i;
                var slot = row.querySelector(".srow__value"), asked = samePage();
                if (slot) slot.textContent = "…";
                item.load().then(function (children) {
                    if (slot) refreshRow(row);
                    if (!asked()) return;
                    levels.push({ node: { label: item.label, icon: item.icon || L.node.icon, children: children, id: item.id, load: item.load }, index: 0 });
                    render("fwd");
                }, function (e) {
                    if (slot) refreshRow(row);
                    APL.toast((e && e.message) || APL.t("Unavailable"));
                });
                break;
            case "tvmode":
                L.index = i;
                var still = samePage();
                sys.tvItem("pictureMode").then(function (it) {
                    if (!still()) return;
                    var curMode = it ? it.value : null, at = 0;
                    var modes = sys.PICTURE_MODES.map(function (m, n) {
                        if (m[0] === curMode) at = n;
                        return { type: "tvoption", label: m[1], v: m[0], selected: m[0] === curMode, desc: item.desc };
                    });
                    levels.push({ node: { label: item.label, icon: L.node.icon, children: modes }, index: at });
                    render("fwd");
                }, function (e) { APL.toast(e.message); });
                break;
            case "tvoption":
                var there = samePage();
                sys.setPictureMode(item.v).then(function () {
                    APL.toast(APL.t("Picture Mode: {mode}", { mode: item.label }), true);
                    if (there()) back();
                }, function (e) { APL.toast(e.message); });
                break;
            case "game":
                sys.game.get().then(function (g) {
                    return sys.game.set(!g.on);
                }).then(function (g) {
                    APL.toast(g.pending ? APL.t("Game Mode requested: it will turn on as soon as you switch to HDMI or USB-C")
                                        : (g.on ? APL.t("Game Mode on") : APL.t("Game Mode off")), true);
                    refreshRow(row);
                }, function (e) { APL.toast(e.message); });
                break;
            case "native":
                L.index = i;
                if (item.options) nativeChoice(item, row);
                break;
            case "nativeoption":
                var shown = samePage();
                sys.native.set(item.id, item.v).then(function () { if (shown()) back(); }, function (e) { APL.toast(e.message); });
                break;
            case "service":
                APL.services.toggle(item.group).then(function () { refreshRow(row); });
                break;
            case "action":
                // done(): the rows of this page show their new values (Android: the keys removed). done(true): a page
                // read when it opens is read again, its rows are no longer the same (js/mediaserver.js)
                var there = samePage();
                item.run(function (again) {
                    if (again && L.node.load) {
                        L.node.load().then(function (children) {
                            if (!there()) return;
                            L.node.children = children;
                            L.index = 0;
                            render();
                        }, function () {});
                        return;
                    }
                    var rows = row.parentNode ? row.parentNode.children : [];
                    for (var r = 0; r < rows.length; r++) if (rows[r]._item) refreshRow(rows[r]);
                });
                break;
            case "info":
                // A value row that can be changed on some platforms (Android: the API keys, typed on the TV)
                if (item.run) item.run(function () { refreshRow(row); });
                break;
            default: break;
        }
    }

    function onKey(code) {
        var row = nav.current();
        // A slider of the screen's settings without Vetro: ◀ ▶ do nothing (no request that can't be answered)
        if (row && (row._item.type === "native" || row._item.type === "tv") && needsVetro(row._item) &&
            (code === APL.KEY.LEFT || code === APL.KEY.RIGHT)) return true;
        if (row && row._item.type === "native" && !row._item.options && (code === APL.KEY.LEFT || code === APL.KEY.RIGHT)) {
            nativeSlide(row._item, row, code === APL.KEY.RIGHT ? 1 : -1);
            return true;
        }
        if (row && row._item.type === "tv" && (code === APL.KEY.LEFT || code === APL.KEY.RIGHT)) {
            var item = row._item;
            sys.tvAdjust(item.id, code === APL.KEY.RIGHT ? 1 : -1, function (nv) {
                row.querySelector(".srow__value").innerHTML = tvHtml(item, nv);
            }).catch(function (e) { APL.toast(e.message); });
            return true;
        }
        if (!row || row._item.type !== "volume") return false;
        if (code === APL.KEY.LEFT || code === APL.KEY.RIGHT) {
            sys.audio.setVolume(sys.audio.getVolume() + (code === APL.KEY.RIGHT ? 1 : -1));
            fillValue(row);
            return true;
        }
        return false;
    }

    function back() {
        if (levels.length > 1) { levels.pop(); render("back"); }
        else close();
    }

    /* ---------- open / close ---------- */
    /* (2.0) One page of its own, over what is on the screen (Today's options): Back closes it.
       page: a menu, or a "dynamic" row, whose children are read first */
    function openPage(page) {
        if (page.load && !page.children) {
            page.load().then(function (kids) { openPage({ label: page.label, icon: page.icon, id: page.id, load: page.load, children: kids }); },
                             function (e) { APL.toast((e && e.message) || APL.t("Unavailable")); });
            return;
        }
        if (isOpen) { levels.push({ node: page, index: 0 }); render("fwd"); return; }
        // Locked, or a kids profile: as for the whole of Settings (after its rows are read, so that the PIN is asked once)
        if (APL.pin && APL.pin.settings(function () { openPage(page); })) return;
        if (!root) buildDom();
        levels = [{ node: page, index: 0, page: true }];
        show();
    }
    /* The rows of a page that are read when it opens, read again: one was added or removed. id: only if that page is
       the one open (Phone Music, Home Alerts). The same rows as before: only their values change, nothing moves. */
    function reload(id) {
        var L = cur(), still = samePage();
        if (!isOpen || !L || (id && L.node.id !== id)) return;
        if (!L.node.load) { render(); return; }
        function names(list) { return list.map(function (c) { return c.type + c.label; }).join("|"); }
        L.node.load().then(function (kids) {
            if (!still()) return;
            var same = id && names(kids) === names(L.node.children), rows = kids.filter(function (c) { return c.type !== "section"; });
            L.node.children = kids;
            if (!same) { render(); return; }
            [].forEach.call(listEl.querySelectorAll(".srow"), function (row, i) { row._item = rows[i]; });
            refreshAll();
        }, function () {});
    }
    /* sectionLabel: the English name of a top-level menu ("Connection"), translated or not. */
    function open(sectionLabel) {
        // (2.0) Locked, or a kids profile: a grown-up's PIN first (pin.js)
        if (APL.pin && !isOpen && APL.pin.settings(function () { open(sectionLabel); })) return;
        if (!root) buildDom();
        levels = [{ node: APL.settingsTree(), index: 0 }];
        if (sectionLabel) {
            var kids = levels[0].node.children;
            for (var i = 0; i < kids.length; i++) {
                if ((kids[i].label === sectionLabel || kids[i].label === APL.t(sectionLabel)) && kids[i].type === "menu") {
                    levels[0].index = i;
                    levels.push({ node: kids[i], index: 0 });
                    break;
                }
            }
        }
        show();
    }
    function show() {
        render();
        // Performance mode: background = pre-blurred artwork of the selected app (no live blur).
        var bl = document.getElementById("bgBlur"), bgEl = root.firstChild;
        bgEl.style.background = (document.body.classList.contains("perf") && bl && bl.style.background)
            ? "linear-gradient(160deg, rgba(36,84,168,0.62), rgba(10,26,66,0.86)), " + bl.style.background
            : "";
        root.classList.add("is-open");
        document.body.classList.add("has-settings");
        APL.pushNav(nav);
        isOpen = true;
    }

    function close() {
        if (!root) return;
        root.classList.remove("is-open");
        document.body.classList.remove("has-settings");
        APL.popNav(nav);
        isOpen = false;
        if (APL.backdropBack) APL.backdropBack();
    }

    /* (2.1) Out of sight for a page that shows the Home Screen (styles.js), and back where it was: its keys wait under that page's */
    function aside(on) {
        if (!isOpen) return;
        root.classList.toggle("is-open", !on);
        document.body.classList.toggle("has-settings", !on);
        if (!on) refreshAll(); else if (APL.backdropBack) APL.backdropBack();
    }

    /* The values on screen read again (weather.js after a city is picked: City and Show the Weather changed
       behind the open page) */
    function refreshAll() {
        if (!isOpen || !listEl) return;
        [].forEach.call(listEl.querySelectorAll(".srow"), function (row) { if (row._item) refreshRow(row); });
    }
    /* (2.0) Pages made elsewhere (buttons.js), whose rows change with what is chosen: node.children is read at each showing.
       here(): a function that says whether the page shown now is still shown, for an answer that comes later. */
    /* (2.1) A list of values opened from outside this file starts on the one already chosen, as the choices above do.
       Not a page that also leads elsewhere (a button's own page: Press, Hold, Original Function). */
    function chosen(node) {
        var n = 0, at = 0, leads = false;
        (node.children || []).forEach(function (c) {
            if (c.type === "section" || (c.when && !c.when())) return;
            if (c.next) leads = true;
            if (c.selected && !at) at = n;
            n++;
        });
        return leads ? 0 : at;
    }
    function push(node, index) { levels.push({ node: node, index: index === undefined ? chosen(node) : index }); render("fwd"); }
    function goBack(n) { while (n-- > 0 && levels.length > 1) levels.pop(); render("back"); }
    function replace(node) { levels[levels.length - 1].node = node; levels[levels.length - 1].index = 0; render(); }

    APL.settings = { open: open, close: close, isOpen: function () { return isOpen; }, refresh: refreshAll, aside: aside, openPage: openPage, reload: reload,
                     push: push, back: goBack, again: function () { render(); }, replace: replace, here: samePage };
})(window);
