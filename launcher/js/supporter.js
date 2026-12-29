/* ============================================================
   supporter.js: what Supporter is, said the same way as in APL TV (2.1.1).

   APL.showSupport()        the word on support: a card over the Home Screen, a few of its own tiles, the icon, one
                            sentence and the code to scan. From Settings, and once a week at most by itself
   APL.supportReminder(n)   that once a week (launcher.js: after a start, and back from an app). Never to a Supporter,
                            never on a kids profile (the user's choice)
   APL.supporterPage(o)     the page of account.js become(): what Supporter adds to each app, the prices, the code
   Not in a store's package (tools/store_play.py): the stores forbid a price and an address to pay.
   ES5: the screens' browsers are old.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys, A = APL.account, T = APL.t;
    if (global.APL_STORE) return;
    var PAGE = "https://aplsuite.com/supporter", SAID = PAGE.replace(/^https:\/\//, "");
    // The two apps' icons, inside the script: a launcher that updates its pages alone gets no new picture file
    var LAUNCHER = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAQDAwQDAwQEBAQFBQQFBwsHBwYGBw4KCggLEA4RERAOEA8SFBoWEhMYEw8QFh8XGBsbHR0dERYgIh8cIhocHRz/2wBDAQUFBQcGBw0HBw0cEhASHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBz/wAARCAEIAQgDASIAAhEBAxEB/8QAHQAAAwACAwEBAAAAAAAAAAAAAAECBwgFBgkEA//EAEYQAAIABAIFBwkECAUFAAAAAAABAgMEEQUGBxITFTEUIVFSVoHSCBYXImGRkpXRGEKClEFTVWJxcpOhMoOEsbIjJTM1Q//EABsBAQEBAAMBAQAAAAAAAAAAAAABAgMEBgcF/8QAKREBAAEDAwEIAgMAAAAAAAAAAAECAxEEFFJRBQYTFRYhMZESQXGB4f/aAAwDAQACEQMRAD8A0pRRJRsUUiRrgBSKRKKQFIpEriNcQKXEpcSVxKApcSlxJKAookpAUUQmO9gLuIVxN3ACRtiYEkviUSBL4kviUSBL4iY3xJfEBMllPiSwJYmNkvgAiSiSCWAAAFEjXAClwKRKKRRSGuJKKAookpAUUQikBaGiUMC0xp2JGmBY7kDuBVwuTcLgMlu4CbAGyWMkAZI2SwESNiYEkviUSAmSxsTAl8BDZL4AIAAgSKRKGgLXEZJRRRSIRSApFIgoCkUQmUmBY0yCgKKITGBdwuTcLgVcLk3C4FXEK4gATYNiACQE2AmJg2IBMTATARI2IBPiSxksBMAYECKJQ0BSKRCKKKRRI0wLTuNMgoCiiExgWmMm40wKuMkNbVTb4LnAu4z0V0W+R1o/maPsvT824JOqsx1FJBPrI1WzperHH62pqwxJLVTUPcdv+xxoc7NT/mNR4yZHl2B6ifY40Odmp/zGo8YfY40Odmp/zGo8YyPLq4j0X0peR1o/laPcwz8pYJOpcx09JHPo43WzpmtHB62pqxRNPWScPeec2trJNcHzlich3EAmwBsQXJABNg2IAbsSAmwExMZICYgYmQIAYAJDJGmBY0SmMCkUSNMotMaZBSYFDTIvYoCh3IuVcCjKfk6ZA9JGl7LmEzpW0w6nm8vrea62Em0TT/mi1YfxGKjffyD8iLC8q45nSqlpVGLzuQ0kT47CU7xtfzTHb/LEjcfaBtD5NqulBtV0ozgfXtA2h8m1XSg2q6UMD69oeS3lFZB9G+l7MeESZezw6om8vorKy2E68SS/li1ofwnq9tV0o1D8vDIixPKuB50ppd6jCJ3IauJLn2E13gb/AJZit/mCBoUK4guaAJsVwABNibuDYA2SAmwExMZJAEjbJbAGAgASGSUmBQ0yUxgUiiExpgWmMkaZRSYyR3Aq4yQAtOxkvL3lB6SsqYLRYLgubauiwuhg2cinlS5WrLhu3ZXgvxbfP0nc/JF0aUekDSRPrMYoZNbgeB0znzpFRAo5U2bHeCVBEnzP70Vv3Ub0+hzRz2Ey38ul/QDz2+1Jpe7dV/8ATk+APtR6Xu3Vf/Tk+A9CvQ5o57CZb+XS/oL0OaOewmW/l0v6EHnt9qPS926r/wCnJ8Afaj0vduq/+nJ8Bsxy3Rr9pf0d+ZWWd2bt5Pfd0r/2H/lte36v1LdJnH0OaOewmW/l0v6Aee32pNL3bqv/AKcnwHF5i8oPSVmzBa3BcazbV12F10Gzn082XK1ZkN07O0F+KT5ug9HvQ5o57CZb+XS/oL0OaOewmW/l0v6AeTDdxGf/ACutGlHo/wBJEiswehk0WB45TKfJkU8CglSpsFoJsEKXMvuxW/eZr8UO4gFcAbEAmwBsQEtkAxNg2IAJG2JsBMBAAkxkjTAsaZBQFDTJTGBRVyLjAodybjKKGmRc7Vo3ydP0g57wHLUiGJ7xqoZc2KFX1JS9aZF3QKIDfzyR8j+ZuiKirp8rUxDMUx4jNuudS2tWTD8C1vxmeNofFTU8ujp5NNTyXLp5EEMuVLUPNBBCrQruSSP19bqxe5gfRtDisz5kpMpZdxXHq+JKjwymmVU2/wClQQt273Zd59vrdWL3M1g8tfPbwXImHZUkTHDVY9P2k+Hg+TSmm+6KY4F+FjA0t89cX89vPHbRb73hvPXv/wDXaa9v4fd/gesmWcyUmbMu4Vj1BEnR4nTS6qVb9CjhTt3O67jx5uzfTyKM9vGsiYjlWfMcVVgE/aSIeLdNNba7oY1EvxIDafaBtD5/W6sXuYet1YvcwMH+Vzkfzy0RVtdIla+IZdmLEZVlzuWlqzofget+A83Gz2OqaeXWU86mqZLmU8+CKXNlxQ80cEStEu9No8mNJGTp+j7PWPZanwxf9tqopcqKJW15T9aXF3wOFgdXFcVwAAuK4iAE2DYgATYNiACQE2ANgIAEmMkaYFJjJGmBYJkjTAsLkjuBdwJHcC4VrOxzWDR4nhdVDWYXWVVFVQpwqdTTYpcaT4rWhadmfDhlO6ifDCld34G2OUaeRl3L1DQKCDXlwa0x2XPHFzxf727j87X67bRERGZl6fu/3fntT8qqpxTDX3ztzz2rzB8xneIPOzPPavMHzGd4jZ7ekvqwfCg3pL6sHwo/N87r4vUehrXOfprD52557VZg+YzvEcRiseN49Pgn4rX1tfPlw6kMyrnxzYoYb3snE3ZXb5jbXekvqwfCg3pL6sHwonndfE9DWuc/TTvc0/qM+/Co8bwGfHPwqvraCfMh1IplJPjlRRQ3vZuFq6ulzG2u9JfVg+FBvSX1YPhQ87r4noa1zn6aw+duee1WYPmM7xB52Z57V5g+YzvEbPb0l9WD4UG9JfVg+FF87r4noa1zn6aw+duee1eYPmM7xHXsZjxPFKqKsxSsqq2qiShc6pmxTI2lwWtE27I2/wB6S+rB8KODzdTyMxZerqBwQa8cGtLequaOHnX+1u81R21VNURVT7OK93HoiiZt1zn+GoUScLsSfdidO6efFC1Z34HwXPQU1flGYfObtubVc0T+juTcBXK4zJbATYDJATYA2IBNgDYCAAAkoBpjJGmBSYyQAtMZFxgUVDzsi5+kqzjQWIzOHecg4dDOxOTNmQ3lyntIr+zh/exmTe8XWMY5UigpMP1+ZRTX/ZHPbwXSeV18VXr0z0fcu69m1ouz6ImPer3n+/h3De76Q3u+k6fvBdIbwXSdLb1PRbq27hvd9Ib3fSdP3gukN4LpG3qN1bdw3u+kN7vpOn7wXSG8F0jb1G6tu4b3fSG930nT94LpDeC6Rt6jdW3cN7vpDe8XWOn7wXSG8F0jb1G6tul5+w6GTic6bLhtLnPaQ29vH+9zosXMzKGa4oKvD9fmcUp/2ZjCdZRs9R2dXNVmIq+YfFO92kp0+vqqo+Kvf7/1ACuI77yptiFcQDbEAmwBsQAAASAAAkxgVe4EjuAyrkgBQXFcdwHc/ekp59XUyqemkzJ9RNiUEuVKhcUUcT4JJc7Z85nvyUso74z1UY/OgvTYHJvLb4OfMvDD3qHXfuAxtIytnCSrQ5axtf6Cb4T9/N/OXZvHPyE3wnovyiLrxe8OURdeL3mZs0T8w7VOtv0RimqXnT5v5y7N45+Qm+E+DE5ePYJDKixPDa+hhmtqB1VPHKUbXFLWSuekvKIuvF7zR/yos5xZl0iPC5U1x0eAyuTJXunOitFMfd6sP4TM2KOjXmGo5yxTvyf12G/J/XZw4E8Gjob/AFHOXMb8n9dhvyf12cOA8Gjob/Uc5cxvyf12cjhkvHsbhmxYZhtfXQymlG6WnjmqBvgnqp2OrGbvJdznFlrSIsKmzXBR49K5M1ey20N4pb7/AFofxF8Gjob/AFHOXSfN/OXZvHPyE3wi8385dm8c/ITfCei/KIuvF7w5RF14veXwKOhv9Rzl5wz8rZwnK0WWsbf+gm+E6rV08+kqZtPUyZkiolROCZKmwuGKCJcU0+dM9SOURdeL3mlXlW5R3Pnqnx+TBamxyTeY1wU+WlDF3uHUfvNRRFMezr3Ltdyc1zlgW4rgFyuMBcVxAAAJsBt2JAAABNgAguJMYFXAkdwGNMQAUBNx3Ad7cXzG+Pk/ZV80dGmGqbL1K7FL18+/Fa6WpC/4QKH3s0qyZhdFjWasIocSq5FJh02oh5TPnxqCCCUueK7fSlZe1m90OkzJcEMMMGacEhghVoYVWQWS/QuJYHeNqG1Okek/JvavBfzkH1D0n5N7V4L+cg+ppHP5rzNIynlrFcbqWtlh9PHOs/vRJerD3xWXeeb9dW1GJVtTW1UxzKqpmRTpsb+9HE22/ezZXyktJuF4rlrD8BwPFaWuVZP29VFSzVMUMEv/AAwtrpid7fumsNzMqdwuK4XIHcLiuFwHc+ihrajDa2mraWNwVVNMhnSo192OFpp+9HzXC4HpTlTM0jNmWsKxyma2WIU8E6y+7E160PdFddxzG1NXPJt0m4XheWsQwHHMVpaGGjn7eljqpqgUUEz/ABQpvoiV7fvGbPSfk3tXgv5yD6mso7vtTF3lA5V87tGmJKVL167C7V8i3F6ievCv4wOL3I5r0n5N7V4L+cg+ootJmS44YoY804JFBErRQusgs0+K4geet78HzAc5nPC6LBc1YvQ4bVyKvDpVRFyafIjUcEcp88NmuhNJ+1HBXMqYmxXAAABXAdybgAAAmwAQXEmMCgJHcBjuIAKAkuXDHNjhly4HHMjahhhXGJvmS94HaMvaN81Zrw91+DYLUVlGpjlbWBwpaytdc7XC6OW9CekDsxVfHL8RtxkXL8vJ+UcIwWFLXpZK2rX3pr9aN/E2dh2q9hrCZaT+hPP/AGYqvjl+IPQln/sxVfHL8RuxtV7DpWlnNvmlkPFq2VGoaudByWm6dpM5k+5az7hiDLSCZLilTI5caSjgicMSTvzp2ZJK5kkuCC5lVAK4XAYCuFwGAriuB+kuXFNmQS4EnHHEoYU3bnbsjvnoSz/2Yqvjl+Ix++dWfBm8eibNvnbkPCa2ZGoquTByWp6dpL9VvvWq+8sRkauehPP/AGYqvjl+IXoT0gdmKr45fiN2dqvYG1XsLiEy0QzDo3zVlTD1X4zgtRR0bmKVtY3C1rO9lzN8bM6sb757y/LzhlHF8FiS16qS9k392avWgfxJGhMyGOVHFLmQOCZA3DFC+MLXM17zMxhSFcQAAAK4DJbAAABNgAh3JuMCgJHcBjuIAKMkaDstLMWfqKbNg1qTC1y2bdczcPNAu+Jp9xjUzjoXzvlLJGBVsWJ4hHKxSunXjhhp449WXCrQK6Vv0xPvEDZ3bPpDa+0xb6dckftab+VmfQfp1yR+1pv5WZ9DkzCMobX2ms/lJ5p5djeHZflR3lUEvlE5L9bGvVXdD/yMkPTrkhJvek52/QqWZz/2NV8xY1OzFjuI4tUP/q1k+Ka11U3zLuVl3GapIcdcCQMqoCQAoCQAoCQAq5nLybM1chxvEcvzY7Sq+XyiSn+tgXrLvh/4mCzk8u41Oy5juHYtTt7WjnwzUusk+dd6uu8QN+Nr7R7X2mLlp1yQ0nvScr/odLM5v7B6dckftab+VmfQ5MwjKO2fSadacctLLufq2bKg1aTFFyyVZcycTtGu6JN96M5+nXJH7Wm/lZn0MaaaM75SzvgVFFhmIRTcUoZ14IYqeODWlxK0Su1bmahfcZnEwMICuIDKgAFcBiuIAABXAgQ7k3GBVwJHcBjuK4FDuMkLgUArhcB3HcQAO4XEAFXAkAKAkAKuK4gAdwuIAC4AK4DAVxXAdwuIAAAuK5A7iuIAABXABBcVxgO4yQuBQXFcYDuMkCigJuO5AwFcdyh3C4gAdwuIAHcLiAB3C4gAdxAFyAAVwuUMCbgA7iuAEAAriuA7iuAAACuACAVxgO4yQAoBXHcB3C4gAoCQuBQCuFwGArjuAXC4AAXC4AAXAAuAAK4XAYCuK4FCuIAHcQBcAAVxAO4gAAAVwAQABA7jACgAAIC47gBQXGAAAABAAAFyAAAAAAKAAAgAABkAABArhcALgK4AAAAAQK4gAoAACD//2Q==",
        APLTV = "data:image/jpeg;base64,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";

    function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
    function pic(cls, src) { var i = el("img", cls); i.alt = ""; i.src = src; return i; }

    /* ---------- the card ---------- */
    /* Up to five tiles of the Home Screen, as they are on it. One drawn on a canvas would come out empty: left out */
    function tiles() {
        var all = document.querySelectorAll("#row0 .tile__card, #rows .tile__card"), out = [], i;
        for (i = 0; i < all.length && out.length < 5; i++) if (!all[i].querySelector("canvas") && !all[i].querySelector(".tile__letter")) out.push(all[i].cloneNode(true));
        return out.length > 4 ? out : out.length > 2 ? out.slice(0, 3) : [];
    }
    APL.showSupport = function () {
        var mine = A.supporter(), node = el("div", "give"), art = el("div", "give__art"), fan = el("div", "give__ps"), qr = el("div", "give__qr"), q = el("div", "give__q"), l = tiles();
        l.forEach(function (c, i) { var p = el("div", "give__p is-" + (i - (l.length - 1) / 2 + 3)); p.appendChild(c); fan.appendChild(p); });
        if (!l.length) art.classList.add("is-bare");
        art.appendChild(fan);
        art.appendChild(pic("give__ic", LAUNCHER));
        node.appendChild(art);
        node.appendChild(el("h2", "give__t", T("Support APL Launcher")));
        node.appendChild(el("p", "give__m", mine ? T("Scan the code with your phone's camera to open the Supporter page on aplsuite.com. Thank you!")
            : T("Free, no ads, made by one person. Supporters pay for its servers and for what comes next.")));
        if (APL.qr) qr.appendChild(APL.qr.canvas(PAGE, 360));
        q.appendChild(el("b", "", mine ? T("Supporter") : T("Become a Supporter")));
        if (!mine) q.appendChild(el("span", "", T("Scan it with your phone's camera")));
        q.appendChild(el("i", "", SAID));
        qr.appendChild(q);
        node.appendChild(qr);
        // One button only, Close: never a way to stop the reminder for good (the user's choice, 14/12)
        APL.alert({ cls: "is-give", node: node, buttons: [{ label: T("Close") }] });
    };

    /* ---------- once a week at most ---------- */
    /* The first time a week after this version starts. Only with the launcher in front, nothing open over it and the
       remote left alone for a moment, or it waits: never over an app, a panel, a video or the screen saver. The date is
       the device's, not a profile's. */
    var SEEN = "apl.supportSeen", EVERY = 7 * 24 * 3600 * 1000, QUIET = 6000, touched = 0;
    global.addEventListener("keydown", function () { touched = Date.now(); }, true);
    function busy() {
        return document.hidden || Date.now() - touched < QUIET || (APL.pin && APL.pin.busy()) || APL.alert.isOpen() ||
            [APL.settings, APL.controlCenter, APL.search, APL.profilesUI, APL.contextMenu, APL.folders, APL.switcher, APL.tonight, APL.styles, APL.who]
                .some(function (p) { return p && p.isOpen && p.isOpen(); }) ||
            (APL.screensaver && APL.screensaver.isActive && APL.screensaver.isActive()) ||
            (APL.trailer && APL.trailer.playing && APL.trailer.playing());
    }
    function kid() { return !!(APL.pin && APL.pin.isKid && APL.pin.isKid(sys.profiles.current())); }
    function write(t) { try { global.localStorage.setItem(SEEN, String(t)); } catch (e) {} }
    APL.supportReminder = function (tries, asked) {
        if (sys.PREVIEW || A.supporter() || kid()) return;
        function later() { if (tries > 0) setTimeout(function () { APL.supportReminder(tries - 1); }, 20000); }
        var seen = 0, now = Date.now();
        // A screen starts at 1970 and gets the time once online: no date to count from until then
        if (now < Date.UTC(2026, 0, 1)) { later(); return; }
        try { seen = parseInt(global.localStorage.getItem(SEEN), 10) || 0; } catch (e) {}
        if (!seen || seen > now) { write(now); return; }
        if (now - seen < EVERY) return;
        if (busy()) { later(); return; }
        // Signed in: a plan bought since, or not renewed for want of a connection, is asked for first. No answer, no card
        if (A.signedIn() && !asked) { A.refresh(true).then(function () { APL.supportReminder(tries, true); }, later); return; }
        write(now);
        APL.showSupport();
    };

    /* ---------- the page ---------- */
    /* What it adds, by the names these things have in Settings; the ones this screen cannot do are left out.
       The six first are the ones shown before See Everything. */
    function launcher() {
        return [["sparkle", T("Styles"), APL.styles], ["moon", T("Tonight"), APL.tonight], ["bulb", T("Scenes"), APL.scenePages], ["clock", T("StandBy Clocks"), APL.standby],
                ["bell", T("Live Doorbell"), APL.doorbell], ["photo", T("Family Album"), APL.familyAlbum], ["eye", T("Museum"), APL.museum], ["timer", T("Live Activities"), APL.activities],
                ["house", T("One Home Screen"), APL.homeSync && APL.homeSync.row()], ["play", T("My Video"), APL.wallMotion && APL.wallMotion.row()],
                ["tv", T("My Films and Series"), APL.wallFilms], ["grid", T("Icon Pack"), APL.iconPack]].filter(function (x) { return x[2]; });
    }
    function apltv() {
        return [["sparkle", T("3D Themes")], ["tv", T("Showtime")], ["sport", T("Stadium Mode")], ["mic", T("Talk While You Watch")], ["person", T("Choose Together")], ["help", T("Ask APL TV")],
                ["search", T("Find the Scene")], ["pencil", T("Learn with Your Series")], ["headphones", T("Radio Commentary")], ["globe", T("Cinema Passport")], ["split", T("Match View")], ["grid", T("Six Profiles, Kids Profiles")]];
    }
    function app(icon, name, note, list) {
        var c = el("div", "supn__app"), h = el("div", "supn__h"), l = el("div", "supn__l");
        h.appendChild(pic("", icon)); h.appendChild(el("b", "", name)); h.appendChild(el("i", "", note));
        list.forEach(function (x) { var s = el("span"); s.innerHTML = APL.icon(x[0], 34); s.appendChild(el("b", "", x[1])); l.appendChild(s); });
        c.appendChild(h); c.appendChild(l);
        return c;
    }
    function apps(all) {
        var n = el("div", "supn__apps"), one = launcher(), two = apltv();
        n.appendChild(app(LAUNCHER, "APL Launcher", T("Your Home Screen"), all ? one : one.slice(0, 6)));
        n.appendChild(app(APLTV, "APL TV", all ? T("And more in the app") : T("Your channels, movies and series"), all ? two : two.slice(0, 6)));
        return n;
    }
    function price(n, per) { var s = el("span"); s.appendChild(el("b", "", n)); s.appendChild(el("i", "", per)); return s; }

    /* o: what (the feature asked for, or nothing), mail (signed in), act (the first button), back() (it is over) */
    APL.supporterPage = function (o) {
        var gone = false, node = el("div", "supn"), side = el("div", "supn__r"), t = el("div", "supn__t"), p = el("div", "supn__p");
        function leave(f) { return function () { gone = true; f(); }; }
        node.appendChild(apps(false));
        if (APL.qr) side.appendChild(APL.qr.canvas(PAGE, 360));
        t.appendChild(el("div", "supn__one", T("One payment, both apps")));
        p.appendChild(price(T("$2.49"), T("a month"))); p.appendChild(price(T("$14.99"), T("a year"))); p.appendChild(price(T("$29.99"), T("for life")));
        t.appendChild(p);
        t.appendChild(el("p", "", SAID + " \u00b7 " + T("VAT not included")));
        if (o.mail) t.appendChild(el("p", "", T("Sign in there with {email}.", { email: o.mail })));
        side.appendChild(t);
        node.appendChild(side);
        APL.alert({
            title: T("Become a Supporter"), cls: "is-sup", node: node,
            message: o.what ? T("{what} comes with Supporter.", { what: o.what }) : T("Both apps stay free. Supporter adds more to each."),
            buttons: [{ label: o.act.label, run: leave(o.act.run) }, { label: T("See Everything"), run: leave(function () { everything(o); }) }, { label: T("Not Now"), run: leave(o.back) }],
            onClose: function () { setTimeout(function () { if (!gone) o.back(); }, 0); }          // the remote's Back
        });
    };
    function everything(o) {
        var node = el("div", "supn is-all");
        node.appendChild(apps(true));
        APL.alert({ title: T("Supporter"), cls: "is-sup", node: node, buttons: [{ label: T("Back") }],
                    onClose: function () { APL.supporterPage(o); } });      // Back, or the remote's
    }
})(window);
