/* Checks the language tables: node tools/test-lang.js
   Every launcher/js/lang-*.js must run, and give a table that has the texts of the others with the same
   {placeholders}. A table is window.APL_LANG_XX = function () { return { ... }; } (built only when it is the
   language in use, js/i18n.js) or a plain object. Missing texts are listed and shown in English: not an error. */
"use strict";
var fs = require("fs"), path = require("path"), dir = path.join(__dirname, "..", "launcher", "js");
var tables = {}, all = {}, errors = 0;
var OVER = "lang-ptpt.js";                       // lies over lang-pt.js: only the texts that differ
function holes(s) { return (s.match(/\{\w+\}/g) || []).sort().join(); }
fs.readdirSync(dir).filter(function (f) { return /^lang-.+\.js$/.test(f); }).forEach(function (f) {
    var w = {};
    new Function("window", fs.readFileSync(path.join(dir, f), "utf8"))(w);
    var name = Object.keys(w)[0], t = w[name];
    tables[f] = typeof t === "function" ? t() : t;
    if (f !== OVER) Object.keys(tables[f]).forEach(function (k) { all[k] = (all[k] || 0) + 1; });
});
Object.keys(tables).forEach(function (f) {
    var t = tables[f], bad = Object.keys(t).filter(function (k) { return typeof t[k] !== "string" || !t[k] || holes(k) !== holes(t[k]); });
    var missing = f === OVER ? [] : Object.keys(all).filter(function (k) { return !(k in t) && all[k] > 1; });
    bad.forEach(function (k) { errors++; console.log("ERROR " + f + ": empty or other placeholders: " + JSON.stringify(k)); });
    console.log(f + ": " + Object.keys(t).length + " texts" + (missing.length ? ", missing: " + missing.map(function (k) { return JSON.stringify(k); }).join(" ") : ""));
});
process.exit(errors ? 1 : 0);
