/* ============================================================
   widgets.js — "Continue Watching", like on Apple TV.

   When an app is selected on the Home Screen, its cards take up the whole
   top of the screen over a blurred background, and the App Switcher shows them too:
     Last Channel           IPTV apps: Hot Player, AquaPlay
     Continue Watching      if one of the last two things watched
                            is an unfinished movie or series (and Stremio)

   Each app keeps its own history: it is read here, read-only
   (root command through Vetro). Nothing is asked of the IPTV provider.
     AquaPlay    keeps its channels' names and logos, and the names of movies:
                 picture from TMDB, with the title drawn on it; channel logo from tv-logos
     Stremio     keeps its recent library: picture and rating from the IMDb
                 ID. Only the useful fields are read, never the account or its key
     Nuvio       keeps its progress (watchProgressItems), most recent first: the
                 same, from the IMDb ID
     APL TV      writes its own Top Shelf (/tmp/apltv-shelf.json): what you were
                 watching at its minute, and the last channel; OK opens it there.
                 On LG too (com.knikt.apltv), read by the launcher's service
     Hot Player  keeps only the episode and the progress, without the name of the
                 series or of the channel: a "Continue" card with the app's
                 artwork, no "Last Channel" card
   Netflix, Prime Video and YouTube leave nothing readable on the screen:
   no card for them. No backslashes in the commands: Vetro doubles them.

   (2.0) Up Next (upnext.js) mixes all these cards in one row, drawn by this file too (NEXT below).
   For it, each card also says what its text says, in "n": { at: last watched (ms), left: minutes,
   s, e: season and episode, type: "tv" | "movie", year, imdb, title: a tidier one }; and a card marked "extra" is only
   for that row, not for the app's own Top Shelf.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys;
    var AQUA = "AquaPlay02.AquaPlay", HOT = "6YLB5zo9te.HotIptv", STREMIO = "IkWsFHtOY9.Stremio";
    var HOME = "/opt/usr/home/owner/apps_rw/";
    var AQUA_STORE = HOME + "AquaPlay02/data/Local Storage/leveldb";
    var AQUA_BLOBS = HOME + "AquaPlay02/data/IndexedDB/file__0.indexeddb.blob";
    var HOT_DB = HOME + "6YLB5zo9te/data/databases/file__0/1";
    var STREMIO_STORE = HOME + "IkWsFHtOY9/data/Local Storage/leveldb";
    // The cards only change after an app was used, and coming back from it empties the cache
    var CACHE_MS = 10 * 60000, DONE_AT = 0.95;          // watched to 95%: it is finished
    var ART_KEY = "apl.wdg.art2";             // 2: pictures with the title drawn on them (liveshelf.js keyArt)
    var root = null, row = null, shownFor = null, shownApp = null, cache = {}, pending = {};
    var MAX_CARDS = 6;                                   // a row that slides past two (slideTo)
    var NEXT = "apl.upnext";                             // Up Next, drawn here like an app's cards (upnext.js)

    /* ---------- names and pictures: kept on the screen, they don't change ---------- */
    var art = {};
    try { art = JSON.parse(global.localStorage.getItem(ART_KEY) || "{}") || {}; } catch (e) {}
    function saveArt(key, value) {
        var keys = Object.keys(art);
        // Up Next looks at more titles: the oldest ones go, not all of them at once
        if (keys.length > 140) keys.slice(0, 50).forEach(function (k) { delete art[k]; });
        art[key] = value;
        try { global.localStorage.setItem(ART_KEY, JSON.stringify(art)); } catch (e) {}
        return value;
    }

    /* The log read here can be empty for a moment, while the app tidies its storage: that is not an
       empty list, the cards already known stay. */
    function readable(output) {
        var text = String(output || "");
        if (!/[a-z]/i.test(text)) throw new Error("nothing to read");
        return text;
    }

    /* "FR | Dune (2024)" -> "Dune": IPTV providers' names carry their prefixes. */
    function cleanTitle(name) {
        return String(name || "").replace(/^\s*[A-Z0-9+]{2,6}\s*[|:\-]\s*/, "").replace(/\s*(\((19|20)[0-9]{2}\)|-\s*(19|20)[0-9]{2})\s*$/, "").trim();
    }
    /* The year that providers add to the name: "EN - Captive - 2026", "Dune (2024)". */
    function yearOf(name) {
        var m = /(?:\(|-\s*)((?:19|20)[0-9]{2})\)?\s*$/.exec(String(name || ""));
        return m ? m[1] : "";
    }
    function minutes(position, duration) { return Math.max(1, Math.round((duration - position) / 60)); }
    function minutesLeft(position, duration) {
        return APL.t("{n} min left", { n: minutes(position, duration) });
    }
    /* A date as an app keeps it: milliseconds, seconds or text. 0 when it says nothing sure. */
    function whenOf(v) {
        var n = Number(v);
        if (n > 1e12) return Math.round(n);
        if (n > 1e9) return Math.round(n * 1000);
        var d = isNaN(n) ? Date.parse(String(v || "")) : 0;
        return d > 1e12 ? d : 0;
    }

    /* ---------- Hot Player ---------- */
    function hotCards() {
        var db = "/tmp/apl-hot.db";
        // A copy: the database stays with Hot Player. [current_time]: without brackets, SQLite reads it as the current time.
        return sys.exec("cp '" + HOT_DB + "' " + db + " 2>/dev/null; sqlite3 -separator '|' " + db + " \"select type,total_time,[current_time],date,title from WatchHistory order by date desc limit 2\"; rm -f " + db).then(function (r) {
            var rows = String(r.output || "").trim().split("\n").map(function (l) { return l.split("|"); }).filter(function (w) {
                var total = parseFloat(w[1]), at = parseFloat(w[2]);
                return w.length >= 5 && /^(series|movie|vod)$/.test(w[0]) && total > 0 && at / total < DONE_AT;
            });
            if (!rows[0]) return [];
            var w = rows[0], total = parseFloat(w[1]) / 1000, at = parseFloat(w[2]) / 1000;
            var app = ((APL.allApps && APL.allApps()) || []).filter(function (a) { return a.id === HOT; })[0] || {};
            var title = w.slice(4).join("|"), ep = /[\s\-|]S\s?([0-9]{1,2})\s?E\s?([0-9]{1,3})\b.*$/i.exec(title);
            return [{ kind: "video", label: APL.t("Continue Watching"), title: title || app.name || "Hot Player", image: app.bg || app.tile || "", appArt: true,
                      progress: at / total, sub: minutesLeft(at, total), n: { at: whenOf(w[3]), left: minutes(at, total), type: w[0] === "series" ? "tv" : "movie", year: yearOf(title),
                                                                         title: cleanTitle(ep ? title.slice(0, ep.index) : title), s: ep ? +ep[1] : undefined, e: ep ? +ep[2] : undefined } }];
        });
    }

    /* ---------- AquaPlay ---------- */
    /* The last channel is only kept as a code (x57072). The name and the logo are in its channel
       list, a file in its IndexedDB database that starts with "ch3:". One record per channel,
       saved by the JavaScript engine. Only the area around the record is read, as numbers:
       the rest of the file holds the subscription's addresses, and none of it leaves here. */
    function aquaLookup(key) {
        if (!/^[A-Za-z0-9_.:-]+$/.test(key)) return Promise.resolve(null);
        return sys.exec("for f in '" + AQUA_BLOBS + "'/*/*/*; do case $(head -c 64 \"$f\" | tr -d '[:cntrl:]') in *ch3:*) " +
                        "o=$(grep -a -b -o -m1 -E 'key\".{1,2}" + key + "\"' \"$f\" | head -1 | cut -d: -f1); " +
                        "if [ -n \"$o\" ]; then s=1; [ \"$o\" -gt 600 ] && s=$((o-600)); " +
                        "tail -c +$s \"$f\" 2>/dev/null | head -c 1100 | od -An -v -tu1; break; fi;; esac; done").then(function (r) {
            var b = String(r.output || "").trim().split(/\s+/).map(Number), info = readChannel(b, key);
            return info ? saveArt("aquach:" + key, info) : null;
        }, function () { return null; });
    }
    function asciiAt(b, at, text) {
        for (var i = 0; i < text.length; i++) if (b[at + i] !== text.charCodeAt(i)) return false;
        return true;
    }
    /* A field of the record: its name, preceded by its length, then its value. */
    function fieldAt(b, at, name) { return b[at] === 34 && b[at + 1] === name.length && asciiAt(b, at + 2, name) ? at + 2 + name.length : -1; }
    function findField(b, name, from, step) {
        for (var i = from; i >= 0 && i < b.length; i += step) {
            var v = fieldAt(b, i, name);
            if (v !== -1) return v;
        }
        return -1;
    }
    /* A value: 34 for 8-bit, 99 for UTF-16 (sometimes after a padding byte), then the length. */
    function textAt(b, i) {
        if (i < 0) return "";
        while (b[i] === 0) i++;
        var tag = b[i++], len = 0, shift = 0, v, s = "", k;
        do { v = b[i++]; len |= (v & 127) << shift; shift += 7; } while (v & 128 && shift < 28);
        if (tag === 34) for (k = 0; k < len && i + k < b.length; k++) s += String.fromCharCode(b[i + k]);
        else if (tag === 99) for (k = 0; k + 1 < len && i + k + 1 < b.length; k += 2) s += String.fromCharCode(b[i + k] | (b[i + k + 1] << 8));
        return s;
    }
    function readChannel(b, key) {
        for (var i = 0; i < b.length; i++) {
            var v = fieldAt(b, i, "key");
            if (v === -1 || textAt(b, v) !== key) continue;
            var name = channelTitle(textAt(b, findField(b, "name", i, -1)));
            var logo = textAt(b, findField(b, "logo", v, 1));
            return name ? { name: name, logo: /^https?:[/][/]/.test(logo) ? logo : "" } : null;
        }
        return null;
    }
    /* "FR - M6 FHD ◉ [BK]" -> "M6": providers add the country, the quality and symbols. */
    function channelTitle(raw) {
        var s = String(raw || "").replace(/[^ -~\u00C0-\u017F]/g, " ").replace(/\[[^\]]*\]|\([^)]*\)/g, " ")
            .replace(/^\s*([A-Z]{2,3}\s*[|:-]+\s*)+/, "")
            .replace(/\b(4K|8K|UHD|FHD|QHD|HD|SD|HEVC|H26[45]|1080[PI]?|720P|[0-9]{2}FPS|BACKUP|VIP|RAW)\b/gi, " ")
            .replace(/\s+/g, " ").replace(/[\s|:_-]+$/, "").trim();
        return s || String(raw || "").replace(/[^ -~\u00C0-\u017F]/g, " ").trim();
    }
    function aquaChannel(key) {
        var known = art["aquach:" + key];
        return (known ? Promise.resolve(known) : aquaLookup(key)).then(function (info) {
            var coded = /^x?[0-9]+$/.test(key);          // a bare code: never shown on screen
            var app = ((APL.allApps && APL.allApps()) || []).filter(function (a) { return a.id === AQUA; })[0] || {};
            var title = info ? info.name : coded ? (app.name || "AquaPlay") : channelName(key);
            var images = [];
            if (info || !coded) images.push(channelLogo(title));
            if (info && info.logo) images.push(info.logo);
            if (!info && coded && app.tile) images.push(app.tile);
            images = images.filter(Boolean);
            return { kind: "channel", label: APL.t("Last Channel"), title: title, image: images[0] || "", images: images };
        });
    }

    /* The last programme can be a series ("s57407") or a movie ("v1504070") rather than a
       channel. Their name is in AquaPlay's catalogue: JSON lists in its database, in UTF-16 when
       a name needs it, hence the pattern that allows a null byte between two letters. Only the name
       comes out, as numbers: movie records also hold the subscription's address. Measured: 0.7 s. */
    function aquaProgramName(key) {
        if (!/^[sv][0-9]+$/.test(key)) return Promise.resolve("");
        var loose = key.split("").concat('"').join(".?");
        return sys.exec("export LC_ALL=C; f=$(grep -a -l -m1 -E 'k.?e.?y.?\".?:.?\".?" + loose + "' '" + AQUA_BLOBS + "'/*/*/* 2>/dev/null | head -1); " +
                        "[ -n \"$f\" ] && tr -d '[:cntrl:]' < \"$f\" | grep -a -o -m1 '\"name\":\"[^\"]*\",\"skey\":\"[^\"]*\",\"key\":\"" + key + "\"' | " +
                        "cut -d'\"' -f4 | od -An -v -tu1").then(function (r) {
            // Latin-1 bytes: what is left of a UTF-16 name once the null bytes are removed
            var name = String(r.output || "").trim().split(/\s+/).map(Number).filter(function (n) { return n >= 32; })
                .map(function (n) { return String.fromCharCode(n); }).join("");
            return name ? saveArt("aquaname:" + key, name) : "";
        }, function () { return ""; });
    }
    /* Its card: the TMDB picture and the title, the progress if AquaPlay kept it. For a series,
       the episode in progress (season, number) and its progress, stored under the episode's code. */
    function aquaProgram(key, resume, episode) {
        var known = art["aquaname:" + key];
        return (known ? Promise.resolve(known) : aquaProgramName(key)).then(function (name) {
            var title = cleanTitle(name || (resume && resume.n) || ""), year = yearOf(name);
            if (!title) return null;
            var artKey = "aqua2:" + title + (year ? " " + year : "");
            var image = art[artKey] ? Promise.resolve(art[artKey]) : APL.live.searchArt(title, year).then(function (a) { return a ? saveArt(artKey, a) : null; });
            return image.then(function (a) {
                var sub = [a ? APL.live.noteOf(a) : "", episode ? "S" + episode.s + " E" + episode.n : "",
                           resume ? minutesLeft(resume.p / 1000, resume.d / 1000) : episode ? "" : key.charAt(0) === "s" ? APL.t("TV Show") : APL.t("content|Movie")].filter(Boolean).join(" · ");
                return { kind: "video", label: APL.t("Continue Watching"), title: title, image: a ? a.image : "", titled: !!(a && a.titled), logo: a ? a.logo || "" : "",
                         progress: resume ? resume.p / resume.d : undefined, sub: sub,
                         n: { at: resume ? resume.t : 0, left: resume ? minutes(resume.p / 1000, resume.d / 1000) : 0, year: year,
                              s: episode ? +episode.s : undefined, e: episode ? +episode.n : undefined, type: key.charAt(0) === "s" ? "tv" : "movie" } };
            });
        });
    }
    /* A movie from its resume point alone: its name and where it stopped. */
    function aquaResume(best) {
        var title = cleanTitle(best.n), key = "aqua2:" + title;
        var image = art[key] ? Promise.resolve(art[key]) : APL.live.searchArt(title).then(function (a) { return a ? saveArt(key, a) : null; });
        return image.then(function (a) {
            var sub = [a ? APL.live.noteOf(a) : "", minutesLeft(best.p / 1000, best.d / 1000)].filter(Boolean).join(" · ");
            return { kind: "video", label: APL.t("Continue Watching"), title: title, image: a ? a.image : "", titled: !!(a && a.titled), logo: a ? a.logo || "" : "",
                     progress: best.p / best.d, sub: sub, n: { at: best.t, left: minutes(best.p / 1000, best.d / 1000), year: yearOf(best.n) } };
        });
    }

    /* The other channel keys: type prefix, then TV id or shortened name, sometimes "~full name". */
    function channelName(key) {
        var k = String(key || "");
        var full = k.indexOf("~") !== -1 ? k.substr(k.indexOf("~") + 1) : k.replace(/^[^:]*:/, "");
        full = full.replace(/[._-]+/g, " ").replace(/ (fr|hd|fhd|uhd|sd|be|ch)$/i, "").trim();
        return full.length <= 4 ? full.toUpperCase() : full.charAt(0).toUpperCase() + full.substr(1);
    }
    /* The French logos from tv-logos (github.com/tv-logo/tv-logos), sharp and on a transparent background:
       the IPTV providers' ones are often small or blurry. Their names, compared without spaces, dashes or
       accents: "CNews", "BFMTV", "L'Équipe" or "Canal+" find theirs. */
    var TV_LOGOS = (
        "6ter ab1 ab3 abx action altice-studio animaux arte automoto-la-chaine b-smart bein-sports-1-french " +
        "bein-sports-2-french bein-sports-3-french bein-sports bet bfm-business bfm-grand-lille " +
        "bfm-grand-littoral bfm-lyon bfm-paris bfm-tv boing boomerang c-news c-news-prime c-star c8 canal-j " +
        "canal-plus-box-office canal-plus-cinemas canal-plus-docs canal-plus-foot canal-plus-formula1 canal-plus " +
        "canal-plus-grand-ecran canal-plus-hello canal-plus-kids canal-plus-ligue1 canal-plus-magic " +
        "canal-plus-moto-gp canal-plus-outremer canal-plus-premier-league canal-plus-series canal-plus-sport-360 " +
        "canal-plus-sport canal-plus-story canal-plus-top-14-rugby cartoon-network chasse-et-peche " +
        "cine-plus-classic cine-plus-emotion cine-plus-family cine-plus-festival cine-plus-frisson cine-plus-ocs " +
        "cine-plus-premier comedie-plus crime-district culturebox disney-channel disney-jr dreamsee " +
        "drive-in-movie-channel equidia europe-2-pop-tv europe1-tv eurosport-1 eurosport-2 france-2 france-24 " +
        "france-3 france-4 france-5 franceinfo game-one golf-plus gulli histoire-tv infosport-plus j-one kto " +
        "la-chaine-meteo lci lcp lequipe ligue-1plus-10 ligue-1plus-2 ligue-1plus-3 ligue-1plus-4 ligue-1plus-5 " +
        "ligue-1plus-6 ligue-1plus-7 ligue-1plus-8 ligue-1plus-9 ligue-1plus m6 m6-music mangas mcm mcm-pop " +
        "mcm-top melody mezzo mezzo-live mgg-tv mon-nickelodeon-junior motorvision-plus motorvision-tv " +
        "multisports-1 multisports-2 multisports-3 multisports-4 multisports-5 multisports-6 multisports " +
        "nickelodeon nickelodeon-junior nickelodeon-plus nickelodeon-teen nolife non-stop-people novelas-tv " +
        "novo19 nrj-12 nrj-hits ocs-choc ocs-city ocs ocs-geants ocs-max ocs-pulp ol-tv olympia-tv one-tv " +
        "paramount-channel-decale paramount-channel paris-premiere pitchoun-tv piwi-plus planete-plus-aventure " +
        "planete-plus-crime planete-plus polar-plus public-senat rfm-tv rmc-decouverte rmc-life rmc-sport-1 " +
        "rmc-sport-2 rmc-sport-3 rmc-sport-4 rmc-sport-access-1 rmc-sport-access-2 rmc-sport-access-3 rmc-sport " +
        "rmc-sport-live-10 rmc-sport-live-11 rmc-sport-live-12 rmc-sport-live-13 rmc-sport-live-14 " +
        "rmc-sport-live-15 rmc-sport-live-16 rmc-sport-live-5 rmc-sport-live-6 rmc-sport-live-7 rmc-sport-live-8 " +
        "rmc-sport-live-9 rmc-sport-news rmc-story rt-france rtl9 science-and-vie-tv seasons serie-club " +
        "sport-en-france stingray-brava stingray-djazz t18 tcm-cinema teletoon-plus-1 teletoon-plus teva tf1 " +
        "tf1-plus tf1-series-films tfx tiji tlc tmc tmc-plus toute-lhistoire trace-caribbean trace-latina " +
        "trace-sport-stars trace-urban trek tv-breizh tv5-monde ultra-nature ushuaia-tv w9 warner-tv " +
        "warner-tv-next ").split(" ");
    var TV_LOGO_URL = "https://raw.githubusercontent.com/tv-logo/tv-logos/main/countries/france/";
    function compact(name) {
        return String(name || "").toLowerCase().replace(/[àâä]/g, "a").replace(/[éèêë]/g, "e").replace(/[îï]/g, "i")
            .replace(/[ôö]/g, "o").replace(/[ùûü]/g, "u").replace(/ç/g, "c").replace(/\+/g, "plus").replace(/&/g, "and")
            .replace(/[^a-z0-9]/g, "");
    }
    var logoIndex = null;
    function channelLogo(name) {
        if (!logoIndex) {
            logoIndex = {};
            TV_LOGOS.forEach(function (slug) {
                if (!slug) return;
                logoIndex[compact(slug)] = slug;
                logoIndex[compact(slug.replace(/-french$/, ""))] = logoIndex[compact(slug.replace(/-french$/, ""))] || slug;
            });
        }
        var slug = logoIndex[compact(name)];
        return slug ? TV_LOGO_URL + slug + "-fr.png" : "";
    }

    /* LevelDB's .log file keeps the writes one after another: the last one is the right one. Values
       are 8-bit or UTF-16 depending on the text: the zeros are removed. */
    function aquaCards() {
        var read = "cat '" + AQUA_STORE + "'/*.log 2>/dev/null | tr -d '[:cntrl:]'";
        return sys.exec(read + " | grep -a -o '\"lastChannel\":[{][^}]*[}]' | tail -1; echo ===; " +
                        read + " | grep -a -o '\"recent\":[{][^}]*[}]' | tail -1; echo ===; " +
                        read + " | grep -a -o '\"resume\":[{].*\"subtitles\"' | tail -1 | tail -c 40000").then(function (r) {
            return parseAqua(readable(r.output));
        });
    }
    function parseAqua(text) {
        var parts = text.split("==="), work = [];
        var last = /"lastChannel":[{]"[^"]*":"([^"]+)"/.exec(parts[0] || "");
        var program = last && /^[sv][0-9]+$/.test(last[1]) ? last[1] : "";
        if (last && !program) work.push(aquaChannel(last[1]));
        // Only if it is one of the last two things watched
        var recent = /"recent":[{]"[^"]*":\[([^\]]*)\]/.exec(parts[1] || "");
        var lastTwo = recent ? recent[1].split(",").slice(0, 2).map(function (s) { return s.replace(/"/g, ""); }) : null;
        // Resume points of movies and episodes ("e" + number), each under its own code, in milliseconds.
        // AquaPlay writes them every 10 s after the first minute, and clears them at the end (the app's js/resume.js).
        var resumes = {}, best = null, re = /"([^"]+)":[{]"p":([0-9]+),"d":([0-9]+),"t":([0-9]+),"n":"([^"]*)"[}]/g, m;
        while ((m = re.exec(parts[2] || ""))) {
            var d = parseInt(m[3], 10), p = parseInt(m[2], 10), t = parseInt(m[4], 10);
            if (!(d > 0 && p / d < DONE_AT)) continue;
            resumes[m[1]] = { p: p, d: d, t: t, n: m[5] };
            if (m[5] && (!lastTwo || lastTwo.indexOf(m[1]) !== -1) && (!best || t > best.t)) best = resumes[m[1]];
        }
        // For a series, the episode in progress: "seriesNext", from the series to the episode, its season and its number
        var episodes = {}, next = /"(s[0-9]+)":[{]"e":"([^"]+)","s":([0-9]+),"n":([0-9]+)/g;
        var tail = (parts[2] || "").split('"seriesNext"')[1] || "";
        while ((m = next.exec(tail))) episodes[m[1]] = { e: m[2], s: m[3], n: m[4] };
        if (program) {
            var episode = episodes[program] || null;
            var resume = program.charAt(0) === "v" ? resumes[program] : episode ? resumes[episode.e] || resumes["e" + episode.e] : null;
            work.push(aquaProgram(program, resume || null, episode));
        }
        else if (best) work.push(aquaResume(best));
        // Up Next: the other movies left unfinished, the latest first
        Object.keys(resumes).filter(function (k) { return /^v[0-9]+$/.test(k) && k !== program && resumes[k] !== best && resumes[k].n; })
            .sort(function (a, b) { return resumes[b].t - resumes[a].t; }).slice(0, 4).forEach(function (k) {
                work.push(aquaResume(resumes[k]).then(function (c) { c.extra = true; return c; }));
            });
        return Promise.all(work).then(function (cards) { return cards.filter(Boolean); });
    }

    /* ---------- Stremio ---------- */
    /* The last write of "library_recent", only the fields listed here. Its profile, right next
       to it, holds the account and its key: they never leave this file. */
    var STREMIO_FIELDS = ['"_id":"[^"]+"', '"name":"[^"]*"', '"type":"[a-z]+"', '"poster":"[^"]*"', '"removed":[a-z]+', '"temp":[a-z]+',
                          '"lastWatched":"[^"]*"', '"timeOffset":[0-9]+', '"duration":[0-9]+', '"video_id":"[^"]*"'].join("|");
    function stremioCards() {
        return sys.exec("export LC_ALL=C; cat '" + STREMIO_STORE + "'/*.log 2>/dev/null | tr -d '[:cntrl:]' | grep -a 'library_recent' | sed -E 's/.*_file:..library_recent//' | " +
                        "grep -a -o -E '" + STREMIO_FIELDS + "' | head -c 120000").then(function (r) {
            return Promise.all(stremioRecent(readable(r.output)).slice(0, MAX_CARDS).map(stremioCard));
        });
    }
    /* A record starts at its "_id". Like Stremio: partly watched, not removed, most recent first. */
    function stremioRecent(text) {
        var byId = {}, cur = null;
        text.split("\n").forEach(function (line) {
            var m = /^"([A-Za-z_]+)":"?(.*?)"?$/.exec(line.trim());
            if (!m) return;
            if (m[1] === "_id") { cur = byId[m[2]] = { id: m[2] }; return; }     // the most recent record replaces the older one
            if (cur && !(m[1] in cur)) cur[m[1]] = m[2];
        });
        return Object.keys(byId).map(function (id) { return byId[id]; }).filter(function (i) {
            var at = parseInt(i.timeOffset, 10) || 0, total = parseInt(i.duration, 10) || 0;
            return i.type !== "other" && (i.removed !== "true" || i.temp === "true") && at > 0 && (!total || at / total < DONE_AT);
        }).sort(function (a, b) { return String(b.lastWatched).localeCompare(String(a.lastWatched)); });
    }
    function stremioCard(item) {
        var key = "stremio:" + item.id;
        var found = art[key] ? Promise.resolve(art[key]) : APL.live.findImdb(item.id).then(function (a) { return a ? saveArt(key, a) : null; });
        return found.then(function (a) {
            a = a || imdbArt(item.id, item.name);
            var at = parseInt(item.timeOffset, 10) / 1000, total = (parseInt(item.duration, 10) || 0) / 1000;
            var episode = /:([0-9]+):([0-9]+)$/.exec(item.video_id || "");
            var sub = [a ? APL.live.noteOf(a) : "", episode ? "S" + episode[1] + " E" + episode[2] : "", total ? minutesLeft(at, total) : ""].filter(Boolean).join(" · ");
            return { kind: "video", label: APL.t("Continue Watching"), title: a ? a.title : item.name, image: a ? a.image : (item.poster || ""),
                     images: a && a.wide && item.poster ? [a.image, item.poster] : undefined,
                     titled: !!(a && a.titled), logo: a ? a.logo || "" : "", progress: total ? at / total : undefined, sub: sub,
                     n: { at: whenOf(item.lastWatched), left: total ? minutes(at, total) : 0, imdb: imdbOf(item.id), type: item.type === "series" ? "tv" : item.type === "movie" ? "movie" : "",
                          s: episode ? +episode[1] : undefined, e: episode ? +episode[2] : undefined } };
        });
    }
    function imdbOf(id) { var m = /^(?:imdb:)?(tt[0-9]+)/.exec(String(id || "")); return m ? m[1] : ""; }
    /* Without a TMDB key an IMDb id finds nothing there: the wide picture and the title's logo Stremio itself shows for
       that id (metahub, no key), instead of a poster cut through its middle */
    function imdbArt(id, name) {
        var tt = imdbOf(id), base = "https://images.metahub.space/";
        return tt && name ? { title: name, image: base + "background/medium/" + tt + "/img", logo: base + "logo/medium/" + tt + "/img", wide: true } : null;
    }

    /* ---------- Nuvio ---------- */
    /* Nuvio's TV app keeps its progress in its local storage, "watchProgressItems": one array, rewritten at
       each save, most recent first (NuvioMedia/NuvioTVSmart, js/data/local/watchProgressStore.js). Only the
       start of its last write is read: the most recent items. Nothing else of the app is read, and no account.
       Its own thresholds: started from 2 %, finished from 90 %. Asked on Reddit, again and again. */
    var NUVIO_APPS = { "NuvioTV001.NuvioTV": "NuvioTV001", "NuvioTVH01.NuvioTVHosted": "NuvioTVH01" };
    var NUVIO_STARTED = 0.02, NUVIO_DONE = 0.9;
    function nuvioReader(pkg) {
        var store = HOME + pkg + "/data/Local Storage/leveldb";
        return function () {
            // Cut at the array's end ("}]"): what the app wrote after it (its account, for one) stays on the screen
            return sys.exec("export LC_ALL=C; cat '" + store + "'/*.log 2>/dev/null | tr -d '[:cntrl:]' | grep -a 'watchProgressItems' | " +
                            "sed -E 's/.*watchProgressItems//' | sed -E 's/[}][]].*/}]/' | head -c 30000").then(function (r) {
                return Promise.all(nuvioRecent(readable(r.output)).slice(0, MAX_CARDS).map(nuvioCard));
            });
        };
    }
    /* The complete objects at the start of the array: the read stops in the middle of one. */
    function topObjects(text, max) {
        var out = [], i = text.indexOf("["), depth = 0, start = -1, inText = false, escaped = false, c;
        if (i < 0) return out;
        for (i = i + 1; i < text.length && out.length < max; i++) {
            c = text.charAt(i);
            if (inText) {
                if (escaped) escaped = false;
                else if (c === "\\") escaped = true;
                else if (c === "\"") inText = false;
                continue;
            }
            if (c === "\"") inText = true;
            else if (c === "{") { if (depth === 0) start = i; depth++; }
            else if (c === "}") {
                depth--;
                if (depth === 0 && start >= 0) { try { out.push(JSON.parse(text.slice(start, i + 1))); } catch (e) {} start = -1; }
            } else if (c === "]" && depth === 0) break;
        }
        return out;
    }
    function nuvioFraction(item) {
        var at = Number(item.positionMs) || 0, total = Number(item.durationMs) || 0;
        if (at > 0 && total > 0) return Math.min(1, at / total);
        var pct = Number(item.progressPercent);
        return isFinite(pct) && pct > 0 ? Math.min(1, pct / 100) : 0;
    }
    /* Started, not finished, one card per film or series (its latest episode), most recent first. */
    function nuvioRecent(text) {
        var seen = {};
        return topObjects(text, 60).filter(function (item) {
            var f = nuvioFraction(item), id = String(item.contentId || "");
            if (!id || seen[id] || f < NUVIO_STARTED || f >= NUVIO_DONE) return false;
            seen[id] = true;
            return true;
        });
    }
    function nuvioCard(item) {
        var id = String(item.contentId), imdb = /^(?:imdb:)?(tt[0-9]+)/.exec(id), key = "nuvio:" + id;
        var found = art[key] ? Promise.resolve(art[key])
            : imdb ? APL.live.findImdb(imdb[1]).then(function (a) { return a ? saveArt(key, a) : null; }, function () { return null; })
            : Promise.resolve(null);
        return found.then(function (a) {
            a = a || imdbArt(id, item.title || item.name);
            var at = (Number(item.positionMs) || 0) / 1000, total = (Number(item.durationMs) || 0) / 1000;
            var sub = [a ? APL.live.noteOf(a) : "", item.season != null && item.episode != null ? "S" + item.season + " E" + item.episode : "",
                       total ? minutesLeft(at, total) : ""].filter(Boolean).join(" · ");
            return { kind: "video", label: APL.t("Continue Watching"), title: (a && a.title) || item.title || item.name || "Nuvio",
                     image: a ? a.image : (item.poster || item.background || ""), titled: !!(a && a.titled), logo: a ? a.logo || "" : "",
                     images: a && a.wide ? [a.image, item.background, item.poster].filter(Boolean) : undefined,
                     progress: nuvioFraction(item), sub: sub,
                     n: { at: whenOf(item.updatedAt), left: total ? minutes(at, total) : 0, imdb: imdb ? imdb[1] : "", type: item.contentType === "series" || item.contentType === "tv" ? "tv" : item.contentType === "movie" ? "movie" : "",
                          s: item.season != null ? +item.season : undefined, e: item.episode != null ? +item.episode : undefined } };
        });
    }

    /* ---------- APL TV ---------- */
    /* APL TV writes its Top Shelf itself, in /tmp/apltv-shelf.json (APL TV's helper service, js/app.js
       pushShelf): titles, pictures, progress and the data to open each one in APL TV. No addresses and no
       account in it. Read as it is; OK on a card opens APL TV at that title or channel (app control
       "resume" / "channel"). On Android, APL TV keeps it for APL Launcher only (its ShelfProvider), read
       through sys.appShelf (android/web/android.js). */
    var APLTV = "APLTVMedia.TV", APLTV_LG = "com.knikt.apltv";
    function apltvShelf() {
        // LG: no shell there, the launcher's own service hands the file over (webos/service, "shelf"); Android: APL TV's ShelfProvider
        if (sys.appShelf) return sys.appShelf();
        return sys.exec("head -c 180000 /tmp/apltv-shelf.json 2>/dev/null").then(function (r) {
            try { return JSON.parse(String(r.output || "")); } catch (e) { throw new Error("nothing to read"); }
        });
    }
    function apltvCards() {
        return apltvShelf().then(function (shelf) {
            if (!shelf || (shelf.app !== APLTV && shelf.app !== APLTV_LG)) throw new Error("nothing to read");
            var list = (shelf.continueWatching || []).filter(function (c) { return c && c.title; }).slice(0, 8), last = shelf.lastChannel;
            var who = sys.profiles && sys.profiles.shelfOf ? sys.profiles.shelfOf(shelf) : "";      // whose list it is (system.js)
            return Promise.all(list.map(apltvArt)).then(function (arts) {
                // The first one, as before; the others for Up Next only
                var cards = list.map(function (c, i) {
                    var a = arts[i], ep = /S\s?([0-9]{1,3})\s*[^A-Za-z0-9]?\s*E\s?([0-9]{1,4})/i.exec(String(c.sub || "")), pos = Number(c.pos) || 0, dur = Number(c.dur) || 0;
                    return { kind: "video", label: APL.t("Continue Watching"), title: String(c.title), image: a.image, images: a.images, titled: !!a.titled, logo: a.logo || "",
                             sub: String(c.sub || ""), progress: c.progress > 0 ? Math.min(1, Number(c.progress)) : undefined, launch: pick(c.data, "resume"), extra: i > 0 || undefined,
                             n: { at: whenOf(c.at), left: pos > 0 && dur > pos ? minutes(pos, dur) : 0, next: !!c.next, who: who, type: c.kind === "series" ? "tv" : c.kind === "movie" ? "movie" : "",
                                  s: ep ? +ep[1] : undefined, e: ep ? +ep[2] : undefined, year: /^(19|20)[0-9]{2}$/.test(String(c.sub || "")) ? String(c.sub) : "" } };
                });
                // The picture of what is on now (APL TV's Favorite Channels row shows the same one), the small
                // logo on top of it, like the other cards' artwork and titled picture; the logo alone, stretched
                // over the whole card, is what showed before there was a picture to use.
                if (last && last.name) cards.push({ kind: "channel", label: APL.t("Last Channel"), title: String(last.name), image: safeUrl(last.image), logo: safeUrl(last.logo),
                                                    sub: String(last.now || ""), progress: last.progress > 0 ? Math.min(1, Number(last.progress)) : undefined, launch: pick(last.data, "channel"), n: { who: who } });
                // (2.0) favorite channels on now, and whose lists these are, with an APL TV that says them (eco.js)
                if (APL.eco) return APL.eco.cards(cards, shelf);
                return cards;
            });
        });
    }
    /* The picture of what you were watching. APL TV gives a wide picture when its provider has one: shown
       as it is. Many titles only come with their poster, a tall picture that a wide card cuts through the
       middle: then the title's wide artwork from TMDB, with its title on it, like the other apps' cards
       (found once from the title and the year, then kept). The poster stays the last resort. */
    function apltvArt(c) {
        var own = safeUrl(c.image), poster = safeUrl(c.poster);
        function file(u) { return u.split("?")[0].split("/").pop(); }
        if (own && (!poster || file(own) !== file(poster))) return Promise.resolve({ image: own });
        var title = String(c.title), year = /^(19|20)[0-9]{2}$/.test(String(c.sub || "")) ? String(c.sub) : "";
        var key = "apltv:" + title + (year ? " " + year : "");
        var found = art[key] ? Promise.resolve(art[key])
            : APL.live && APL.live.searchArt ? APL.live.searchArt(title, year).then(function (a) { return a ? saveArt(key, a) : null; }, function () { return null; })
            : Promise.resolve(null);
        return found.then(function (a) {
            var tall = own || poster;
            return a && a.image ? { image: a.image, images: [a.image, tall].filter(Boolean), titled: !!a.titled, logo: a.logo || "" } : { image: tall };
        });
    }
    function safeUrl(u) {
        // (2.0) or the small picture itself (docs/apl-tv-link.md)
        if (/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+\/=]{16,20000}$/.test(String(u || ""))) return String(u);
        return /^https?:\/\/[^\s'"<>]+$/.test(String(u || "")) ? String(u) : "";
    }
    function pick(data, key) { var v = data && data[key]; return v && /^[A-Za-z0-9_.:|-]{1,80}$/.test(String(v)) ? { key: key, value: String(v) } : null; }
    /* Opens the app with one piece of app control data (APL TV: resume=<title>, channel=<channel>), plus the
       profile in use (sys.profiles.appData: APL TV opens on the same person) */
    function launchWith(app, launch) {
        if (APL.pin && APL.pin.app(app, function () { launchWith(app, launch); })) return;      // (2.0) a locked app, or no screen time left
        var params = {}, extra = APL.sys.profiles && APL.sys.profiles.appData ? APL.sys.profiles.appData(app.id) : null;
        params[launch.key] = launch.value;              // first: an older Android launcher sends only the first one
        Object.keys(launch.more || {}).forEach(function (k) { params[k] = launch.more[k]; });       // (2.0) eco.js open
        Object.keys(extra || {}).forEach(function (k) { params[k] = extra[k]; });
        // LG: the same data as launch parameters ({"resume": "…"}, {"channel": "…"}); Android: as Intent extras
        if ((sys.platform === "webos" || sys.platform === "android") && APL.platform && APL.platform.launch) {
            if (APL.sys.profiles) APL.sys.profiles.noteLaunch(app.id);
            APL.platform.launch(app.id, params).catch(function () { APL.openApp(app); });
            return;
        }
        try {
            var T = global.tizen;
            var ctl = new T.ApplicationControl("http://tizen.org/appcontrol/operation/default", null, null, null,
                                               Object.keys(params).map(function (k) { return new T.ApplicationControlData(k, [String(params[k])]); }));
            if (APL.sys.profiles) APL.sys.profiles.noteLaunch(app.id);
            T.application.launchAppControl(ctl, app.id, function () {}, function () { APL.openApp(app); });
        } catch (e) { APL.openApp(app); }
    }

    /* ---------- cards ---------- */
    var READERS = {};
    READERS[APLTV] = apltvCards;
    READERS[APLTV_LG] = apltvCards;
    READERS[AQUA] = aquaCards;
    READERS[HOT] = hotCards;
    READERS[STREMIO] = stremioCards;
    Object.keys(NUVIO_APPS).forEach(function (id) { READERS[id] = nuvioReader(NUVIO_APPS[id]); });
    /* Another platform's cards for any app (android.js: what the app put in Android TV's Watch Next row) */
    function readerOf(id) { return READERS[id] || (APL.platform && APL.platform.cardsReader ? APL.platform.cardsReader(id) : null); }

    /* The cards show at once, in their last known version. Reading the data takes only
       10 to 30 ms, but goes through the relay (bridge/service.js): stopped after 15 min without requests,
       it takes several seconds to start again (up to 4.9 s measured). So the reading happens on the side. */
    var KNOWN_KEY = "apl.wdg.cards";
    var known = {};
    try { known = JSON.parse(global.localStorage.getItem(KNOWN_KEY) || "{}") || {}; } catch (e) {}

    /* Without the pictures made by genart.js: they are too heavy to be kept twice. */
    function light(c) {
        var copy = {}, k;
        for (k in c) copy[k] = c[k];
        if (/^data:/.test(copy.image || "")) copy.image = "";
        if (copy.images) copy.images = copy.images.filter(function (u) { return !/^data:/.test(u); });
        return copy;
    }
    function remember(id, cards) {
        known[id] = cards.map(light);
        try { global.localStorage.setItem(KNOWN_KEY, JSON.stringify(known)); } catch (e) {}
    }
    function lastKnown(id) {
        if (!known[id]) return null;
        var app = ((APL.allApps && APL.allApps()) || []).filter(function (a) { return a.id === id; })[0] || {};
        return known[id].map(function (c) {
            if (!c.appArt || c.image) return c;
            var copy = light(c);
            copy.image = app.bg || app.tile || "";
            return copy;
        });
    }

    /* null if reading failed: what is on screen then stays. */
    function readCards(id) {
        var c = cache[id];
        if (c && Date.now() - c.at < CACHE_MS) return Promise.resolve(c.cards);
        if (pending[id]) return pending[id];
        pending[id] = readerOf(id)().then(function (cards) {
            cache[id] = { cards: cards, at: Date.now() };
            delete pending[id];
            remember(id, cards);
            return cards;
        }, function () { delete pending[id]; return null; });
        return pending[id];
    }

    function own(cards) { return (cards || []).filter(function (c) { return !c.extra; }); }        // not the ones for Up Next
    function cardsFor(id) {
        if (!readerOf(id) || sys.PREVIEW) return Promise.resolve([]);
        var read = readCards(id), last = lastKnown(id);
        return last ? Promise.resolve(own(last)) : read.then(own);
    }

    function el(tag, cls, text) {
        var e = document.createElement(tag);
        e.className = cls;
        if (text !== undefined) e.textContent = text;
        return e;
    }

    function cardEl(c) {
        if (c.live && APL.eco) return APL.eco.cardEl(c);      // (2.0) a favorite channel of APL TV, on now
        var card = el("div", "wdg__card wdg__card--" + c.kind);
        var pic = el("div", "wdg__pic");
        // While waiting for the picture, or if none comes: the channel's name, the icon for a video
        if (c.kind === "channel") pic.appendChild(el("div", "wdg__mark", c.title));
        else pic.innerHTML = APL.icon("photo", 96, 1.4);
        card.appendChild(pic);
        var images = c.images || (c.image ? [c.image] : []);
        // A card is about a quarter of the screen wide: TMDB's 1280 px picture, never its 4K original
        var sized = images.map(function (u) { return APL.artSize ? APL.artSize(u, "w1280") : u; });
        (function next(i) {
            if (i >= images.length) return;
            var probe = new global.Image();
            probe.onload = function () {
                pic.innerHTML = "";
                pic.style.backgroundImage = "url('" + sized[i].replace(/'/g, "%27") + "')";
                // The title is already on the picture: it isn't written a second time
                if (c.titled && images[i] === c.image) card.classList.add("is-titled");
                // A channel with a real picture of what is on now (not just its logo, stretched, in the middle
                // of the usual plain card): fills the card like the other cards' artwork does.
                if (c.kind === "channel") card.classList.add("is-art");
            };
            probe.onerror = function () { next(i + 1); };
            probe.src = sized[i];
        })(0);
        if (c.logo) {
            var logo = el("img", "wdg__logo");
            logo.onload = function () { card.classList.add("is-titled"); };
            logo.onerror = function () { if (logo.parentNode) logo.parentNode.removeChild(logo); };
            logo.src = APL.artSize ? APL.artSize(c.logo, "w500") : c.logo;
            card.appendChild(logo);
        }
        var txt = el("div", "wdg__txt");
        txt.appendChild(el("div", "wdg__label", c.label));   // in the App Switcher; on the Home Screen, the heading is above
        txt.appendChild(el("div", "wdg__title", c.title));
        if (c.sub) txt.appendChild(el("div", "wdg__sub", c.sub));
        card.appendChild(txt);
        if (c.progress !== undefined) {
            var bar = el("div", "wdg__bar"), fill = el("i", "");
            fill.style.width = Math.round(c.progress * 100) + "%";
            bar.appendChild(fill);
            card.appendChild(bar);
        }
        return card;
    }

    /* Blurred background, like on tvOS: the picture is drawn once into a tiny canvas that the screen
       stretches. No blur is recomputed while navigating. */
    var blur = null, blurToken = 0;
    /* The dock, the clock pill and the Control Center are glass cut from the picture behind them (glass.js).
       With the cards up, the picture on screen is the cards' own blurred one, not the Top Shelf's: the glass
       is given that picture, then the Top Shelf's back when the cards go. It kept the app before's picture
       behind Nuvio's cards on a Frame (#57). */
    var glassSrc = "";
    function glassFollow(src) {
        if (!APL.glass || !APL.glass.setSource) return;
        if (src) {
            if (src !== glassSrc) { glassSrc = src; APL.glass.setSource(src); }
        } else if (glassSrc) {
            glassSrc = "";
            APL.glass.release();
        }
    }
    /* LG, 4K: the blurred picture is opaque (its margin covers the canvas), so the screen draws it without
       blending, and once it has faded in, the gradient under it stops being drawn (launcher.css, wdg--blurred) */
    var LG = !!(APL.platform && APL.platform.directGlass), blurredAt = 0;
    var blurShown = "";          /* the picture the cards' blur shows now, for the glass */
    function paintBlur(src, soft) {
        var token = ++blurToken;
        blur.style.opacity = "0";
        blurShown = "";
        global.clearTimeout(blurredAt);
        if (root) root.classList.remove("wdg--blurred");
        if (!src) { glassFollow(""); return; }
        var img = new global.Image();
        /* Drawn into 192 x 108: TMDB's 300 px copy. Its 4K original was decoded whole by the page
           itself when the canvas was drawn, 0.4 s with nothing moving on an LG G5 */
        if (APL.artSize) src = APL.artSize(src, "w300");
        img.onload = function () {
            if (token !== blurToken) return;
            var ctx = LG ? blur.getContext("2d", { alpha: false }) : blur.getContext("2d"), w = blur.width, h = blur.height, m = 14;
            ctx.clearRect(0, 0, w, h);
            if ("filter" in ctx) ctx.filter = "blur(" + (soft ? 16 : 5) + "px) saturate(150%) brightness(0.85)";
            var r = Math.max((w + 2 * m) / img.naturalWidth, (h + 2 * m) / img.naturalHeight);
            var dw = img.naturalWidth * r, dh = img.naturalHeight * r;
            ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
            blur.style.opacity = "1";
            blurShown = src;
            if (LG) blurredAt = global.setTimeout(function () {
                if (token === blurToken && root) root.classList.add("wdg--blurred");
            }, 300);                                        // after its 240 ms fade
            if (root && root.classList.contains("is-on")) glassFollow(src);
        };
        img.src = src;
    }

    function build() {
        root = el("div", "wdg");
        var back = el("div", "wdg__bg");
        blur = document.createElement("canvas");
        blur.className = "wdg__blur";
        blur.width = 192; blur.height = 108;
        back.appendChild(blur);
        row = el("div", "wdg__row");
        root.appendChild(back);
        root.appendChild(row);
        // Below the clock and the dock, above the Top Shelf picture and its gradient
        var scrim = document.querySelector(".scrim");
        scrim.parentNode.insertBefore(root, scrim.nextSibling);
        watchFade();
    }

    function addCard(c, i, list) {
        if (shownFor === NEXT) { row.appendChild(APL.upNext.item(c, i, list || [])); return; }
        var item = el("div", "wdg__item");
        item.appendChild(el("div", "wdg__heading", c.label));
        item.appendChild(cardEl(c));
        row.appendChild(item);
    }

    /* Next to the app's cards: a movie or series of the moment, with its rating. A different one each
       time you come back from an app: few movie apps have a place in the dock, so these ratings would
       not be seen otherwise. */
    var trendN = 0;
    function trendCard() {
        if (!APL.live || !(APL.live.keys().tmdb || APL.live.keys().tmdbServer) || !APL.live.hasSource({ live: "trending" })) return Promise.resolve(null);
        return APL.live.itemsNow({ live: "trending" }).then(function (items) {
            var rated = (items || []).filter(function (i) { return i.rating && i.card; });
            if (!rated.length) return null;
            var i = rated[trendN % rated.length];
            return { kind: "video", label: APL.t("Popular This Week"), title: i.title, image: i.card, sub: APL.live.metaOf(i) };
        }).catch(function () { return null; });
    }

    function render(cards) {
        row.innerHTML = "";
        row._cards = cards;
        root.classList.toggle("wdg--next", shownFor === NEXT);
        cards.forEach(addCard);
        var video = cards.filter(function (c) { return c.kind === "video" && c.image; })[0];
        // A blurred logo shows nothing: for a channel, the colours of the app's background
        paintBlur(video ? video.image : (shownApp && shownApp.bg) || (cards[0] && cards[0].image), !video);
        setShown(cards.length > 0);
        row.style.transform = "";
        rowShift = 0;
        markOut(0);
    }

    /* On the Home Screen: the cards of the selected app, and of it alone. We wait for the focus to
       settle: while moving along the dock, nothing is read or drawn. Coming up from the grid, the
       Home Screen slides for 200 ms and its blurred background goes away: the cards wait for the
       end of it. The reading runs a command on the screen: after the cards already known, never
       during an animation. */
    var SETTLE_MS = 140, FROM_GRID_MS = 320, READ_LATER_MS = 900;
    var showTimer = null, readTimer = null, painted = "";
    function show(app, fromGrid) {
        var id = app && app.id, same = id === shownFor;
        shownFor = id;
        shownApp = app;
        if (!root) build();
        clearTimeout(showTimer);
        clearTimeout(readTimer);
        guest = null;
        if (id === NEXT) {
            // Up Next in the place of the first app's Top Shelf: from what is already known, read again on the side
            if (!same) setShown(false);
            showTimer = setTimeout(function () {
                paint(NEXT, APL.upNext.cards());
                readTimer = setTimeout(APL.upNext.refresh, READ_LATER_MS);
            }, fromGrid ? FROM_GRID_MS : same ? 0 : SETTLE_MS);
            return;
        }
        if (!same) setShown(false);
        if (!readerOf(id) || sys.PREVIEW) return;
        if ((sys.pref("continueStyle") || "cards") !== "cards") { setShown(false); return; }   // on the wall, or off (#56, #66)
        showTimer = setTimeout(function () {
            var last = lastKnown(id);
            if (last) paint(id, own(last));
            readTimer = setTimeout(function () {
                readCards(id).then(function (cards) { if (cards && shownFor === id) paint(id, own(cards)); });
            }, last ? READ_LATER_MS : 0);
        }, fromGrid ? FROM_GRID_MS : SETTLE_MS);
    }
    /* Same cards as on screen: nothing is redrawn. While on the cards, nothing moves under the focus. */
    function paint(id, cards) {
        var text = id + JSON.stringify(cards.map(light));
        if (text === painted) {
            setShown(cards.length > 0);
            /* The same cards back (from the grid, or after an app without any): setShown(false) gave the glass
               the Top Shelf's picture, so it takes the cards' own again (#57) */
            if (cards.length && blurShown) glassFollow(blurShown);
            return;
        }
        if (focused) return;
        painted = text;
        render(cards);
        // No card: the Top Shelf, with its movie and its rating. Two cards: the row is full.
        if (cards.length !== 1 || id === NEXT) return;
        trendCard().then(function (c) {
            if (!c || painted !== text || document.hidden) return;
            addCard(c);
            markOut(rowShift);
            // The background follows the movie, unless the app has its own movie picture to show
            if (!cards.some(function (x) { return x.kind === "video" && x.image && !x.appArt; })) paintBlur(c.image);
        });
    }
    function setShown(on) {
        root.classList.toggle("is-on", on);
        if (!on) glassFollow("");                           // the Top Shelf's picture is behind the glass again
        document.body.classList.toggle("has-wdg", on);      // instead of the Top Shelf and its hint
        if (!on) document.body.classList.remove("wdg-solid");
    }
    /* LG: once faded in, the cards' opaque background covers the screen whole, and the backdrop and its scrim
       under it stop being drawn (launcher.css). Their fade (wdgIn) starts again each time the cards come back
       on screen, from the grid too, and the backdrop is drawn again for the length of it. */
    function watchFade() {
        if (!LG) return;
        root.addEventListener("animationstart", function (e) {
            if (e.target === root) document.body.classList.remove("wdg-solid");
        });
        root.addEventListener("animationend", function (e) {
            if (e.target === root && root.classList.contains("is-on")) document.body.classList.add("wdg-solid");
        });
    }

    /* Back from an app: what was just watched counts right away. */
    document.addEventListener("visibilitychange", function () {
        if (document.hidden || APL.ccOverlay || (shownFor !== NEXT && !readerOf(shownFor))) return;
        delete cache[shownFor];
        trendN++;
        painted = "";
        show(shownApp);
    });

    /* ▲ from the dock: up onto the cards. OK resumes the app, ▼ or Back go back down. */
    var nav = null, focused = false;
    function focusCards() {
        var tiles = root && root.classList.contains("is-on") ? Array.prototype.slice.call(root.querySelectorAll(".wdg__card")) : [];
        if (!tiles.length) return false;
        if (!nav) {
            nav = new APL.Nav({
                onSelect: function (i) {
                    var a = shownApp, c = row && row._cards && row._cards[i], mixed = shownFor === NEXT;
                    leaveCards();
                    if (mixed) { APL.upNext.run(c); return; }
                    if (a && c && c.launch) launchWith(a, c.launch); else if (a) APL.openApp(a);
                },
                onBack: leaveCards,
                onEdge: function (dir) { if (dir === "down") leaveCards(); },
                onFocus: function (i, t) { slideTo(t); },
                // Hold OK on an Up Next card: its menu (upnext.js). An app's own cards have none, OK acts at once
                canHold: function () { return shownFor === NEXT; },
                onLongPress: function (i, t) { if (shownFor === NEXT) APL.upNext.menu(row._cards[i], t); }
            });
        }
        if (APL.eco && !nav._eco) { nav._eco = true; APL.eco.holdable(nav, function () { return row && row._cards; }); }      // (2.0) OK held on a channel
        nav.setTiles(tiles);
        nav.focus(0);
        APL.pushNav(nav);
        document.body.classList.add("wdg-focus");
        focused = true;
        return true;
    }
    /* More than two cards (Nuvio, Stremio, Android TV's Play Next: up to MAX_CARDS): the third one peeks at the
       right edge, and the row slides so the card in focus is whole on screen (asked on Reddit: "only two"). */
    var SAFE_RIGHT = 1830;                               // the stage is 1920 wide, the row starts at 90
    var rowShift = 0;            /* how far the row has slid left, for markOut */
    function slideTo(card) {
        var item = card && card.parentNode;
        if (!item || !row) return;
        if (shownFor === NEXT) { rowShift = APL.upNext.slide(row, item, rowShift); markOut(rowShift); return; }
        var right = 90 + item.offsetLeft + item.offsetWidth, shift = Math.max(0, right - SAFE_RIGHT);
        row.style.transform = shift ? "translateX(" + (-shift) + "px)" : "";
        rowShift = shift;
        markOut(shift);
    }
    /* A card cut by the edge of the screen keeps its picture, not its heading: at the right edge the heading
       ran under the clock pill (seen on the M8 with Stremio). */
    function markOut(shift) {
        if (!row) return;
        [].forEach.call(row.children, function (item) {
            var left = 90 + item.offsetLeft - shift, right = left + item.offsetWidth;
            item.classList.toggle("is-out", left < 0 || right > SAFE_RIGHT + 1);
        });
        if (shownFor === NEXT) APL.upNext.seen(row, shift);
    }
    function leaveCards() {
        if (!focused) return false;
        if (row) row.style.transform = "";
        rowShift = 0;
        markOut(0);                  // the row is back in place: the headings of the cards on screen again
        focused = false;
        var c = nav.current();
        if (c) c.classList.remove("is-focused");
        APL.popNav(nav);
        document.body.classList.remove("wdg-focus");
        if (guest) show(guest);                                  // opened over an app's Top Shelf: that one is back
        else if (shownFor === NEXT) show(shownApp);              // what was read meanwhile
        return true;
    }

    /* ---------- Up Next (upnext.js) ---------- */
    var guest = null;            /* the app whose Top Shelf Up Next was opened over */
    /* Opened by a press, over the Top Shelf of the app in focus; that one comes back when the cards are left */
    function openNext(app, next, cards) {
        if (!root) build();
        if (focused || !cards.length) return false;
        clearTimeout(showTimer);
        clearTimeout(readTimer);
        if (shownFor !== NEXT) { shownFor = NEXT; shownApp = next; guest = app; }
        painted = "";
        paint(NEXT, cards);
        return focusCards();
    }
    /* The list changed. redraw: under the focus too (a card just taken out), which stays at the same place. */
    function updateNext(cards, redraw) {
        if (shownFor !== NEXT) return;
        if (!focused) { if (root.classList.contains("is-on")) paint(NEXT, cards); return; }
        if (!redraw) return;
        if (!cards.length) { leaveCards(); return; }
        var at = nav.index, shift = rowShift;
        painted = NEXT + JSON.stringify(cards.map(light));
        render(cards);
        row.style.transform = shift ? "translateX(" + (-shift) + "px)" : "";
        rowShift = shift;
        nav.setTiles(Array.prototype.slice.call(root.querySelectorAll(".wdg__card")), true);
        nav.focus(Math.min(at, cards.length - 1));
    }

    /* OK on a Continue Watching title shown full screen on the wall (liveshelf.js continueSource) */
    function resume(app, c) {
        if (app && c && c.launch) launchWith(app, c.launch); else if (app) APL.openApp(app);
    }

    APL.widgets = {
        launch: launchWith,
        show: show, cardsFor: cardsFor, cardEl: cardEl, focusCards: focusCards, leaveCards: leaveCards, resume: resume,
        hasCards: function (id) { return !!readerOf(id); },
        /* For Up Next: what is known of an app's cards, a new reading of them, and cards read elsewhere (Android: all at once) */
        known: function (id) { return lastKnown(id) || []; },
        reads: function (id) { return !!READERS[id]; },
        read: function (id) { delete cache[id]; return readCards(id); },
        put: function (id, cards) { cache[id] = { cards: cards, at: Date.now() }; remember(id, cards); },
        drop: function (id) { if (known[id]) { delete cache[id]; delete known[id]; try { global.localStorage.setItem(KNOWN_KEY, JSON.stringify(known)); } catch (e) {} } },
        openNext: openNext, updateNext: updateNext, launchWith: launchWith, showingNext: function () { return shownFor === NEXT && !!root && root.classList.contains("is-on"); },
        isShowing: function () { return !!root && root.classList.contains("is-on"); }
    };
})(window);
