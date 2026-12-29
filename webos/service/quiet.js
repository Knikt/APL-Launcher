/* ============================================================
   quiet.js: Quiet Hours with an app in front, on LG (2.1).

   The launcher's page (launcher/js/quiethours.js) keeps the volume under the limit while it is on screen, and holds a
   subscription here meanwhile. With an app in front, this service follows the TV's own volume (the subscription of
   LG Connect Apps, ssap://audio/getVolume) and does the same, with the same rules (quietrules.js, copied here by
   tools/make-webos.py). The word is a notification of the TV. Only between the two hours is the volume followed.
   What was allowed and the night already begun stay in /tmp: the service alone can be restarted.
   ============================================================ */
"use strict";

var fs = require("fs");
var RULES = require("./quietrules.js");
var FILE = "/tmp/com.knikt.apllauncher.quiet";

/* o { tv(): the ssap client, paired(): may it be asked?, toast(text), log(text) } */
function create(o) {
    var conf = null, words = {}, st = RULES.state(), ear = false, end = null, timer = 0, retry = 0, turn = 0;
    try { st = RULES.state(JSON.parse(fs.readFileSync(FILE, "utf8"))); } catch (e) {}
    function keep(s) { st = RULES.state(s); try { fs.writeFileSync(FILE, JSON.stringify(st), { mode: 384 }); } catch (e) {} }

    var engine = RULES.create({
        set: function (v) { o.tv().request("ssap://audio/setVolume", { volume: v }).catch(function (e) { o.log("quiet hours: " + e.message); }); },
        say: function (what) { if (words[what]) o.toast((words.title ? words.title + ". " : "") + words[what]); },
        save: keep
    });
    function drop() {
        turn++;
        clearTimeout(timer);
        engine.stop();
        if (end) try { end(); } catch (e) {}
        end = null;
    }
    /* Followed from the start of the quiet hours to their end; looked at again every 10 minutes at most, since a TV's
       clock can be put right meanwhile */
    function follow() {
        drop();
        if (!conf || !ear) return;
        var t = Date.now(), w = RULES.known(t) ? RULES.span(conf, t) : null, me = turn;
        if (!w || !o.paired()) { timer = setTimeout(follow, w ? 60000 : RULES.known(t) ? Math.min(600000, RULES.next(conf, t) - t + 200) : 60000); return; }
        timer = setTimeout(follow, w[1] - t + 1000);
        end = o.tv().subscribe("ssap://audio/getVolume", {}, function (m) {
            if (me !== turn || !m) return;
            var s = m.volumeStatus || m, v = typeof s.volume === "number" ? s.volume : -1;
            if (s.adjustVolume === false) v = -1;                                   // a sound system with its own volume: left alone
            engine.volume(v, s.muteStatus === true || m.muted === true || m.mute === true);
        }, function () { if (me === turn) { clearTimeout(timer); timer = setTimeout(follow, Math.min(60000, 5000 * ++retry)); } });
        engine.configure(conf, st);
    }
    return {
        on: function () { return !!conf; },
        state: function () { return st; },
        /* c: what Settings holds with the sentences of the screen's language, or null: off. s: the page's state. */
        configure: function (c, s) {
            conf = RULES.clean(c);
            words = {};
            ["title", "start", "over", "allowed"].forEach(function (k) { var w = c && c.words && c.words[k]; if (typeof w === "string") words[k] = w.slice(0, 200); });
            if (s) { s = RULES.state(s); if (s.at >= st.at) keep(s); }
            follow();
        },
        /* Is an app in front? The page says no as long as it is on screen. */
        listen: function (yes) {
            if (yes === ear) return;
            ear = yes;
            retry = 0;
            follow();
        }
    };
}

module.exports = { create: create };
