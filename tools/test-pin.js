/* The PIN's hash (launcher/js/pin.js) against Node's own SHA-256: node tools/test-pin.js */
"use strict";
var fs = require("fs"), path = require("path"), crypto = require("crypto");
var list = [{ id: "p1", name: "A" }], store = {};
var win = {
    localStorage: { getItem: function (k) { return k in store ? store[k] : null; } }, crypto: { getRandomValues: function (a) { return crypto.randomFillSync(a); } }, tizen: null,
    APL: { KEY: {}, addHotkey: function () {}, t: function (s) { return s; },
           sys: { save: function (k, v) { store[k] = JSON.stringify(v); }, pref: function () {}, profiles: { list: function () { return list; }, current: function () { return list[0]; } } } }
};
function load() { new Function("window", fs.readFileSync(path.join(__dirname, "..", "launcher", "js", "pin.js"), "utf8"))(win); return win.APL.pin; }
var errors = 0;
function is(what, ok) { console.log((ok ? "ok     " : "ERROR  ") + what); if (!ok) errors++; }
/* The same thing, said with Node's functions */
function wanted(pin, salt, rounds) {
    var h = Buffer.alloc(32);
    for (var i = 0; i < rounds; i++) h = crypto.createHash("sha256").update(Buffer.concat([h, Buffer.from(salt + pin, "latin1")])).digest();
    return h.toString("hex");
}
var P = load(), bad = 0, n;
for (n = 0; n < 400; n++) {
    var pin = ("000" + crypto.randomInt(10000)).slice(-4), salt = crypto.randomBytes(8).toString("hex"), rounds = 1 + n % 37;
    if (P.hash(pin, salt, rounds) !== wanted(pin, salt, rounds)) bad++;
}
is("400 random PINs and salts, 1 to 37 rounds", bad === 0);
is("8000 rounds", P.hash("0000", "0123456789abcdef", 8000) === wanted("0000", "0123456789abcdef", 8000));
is("another salt, another hash", P.hash("1234", "0123456789abcdef", 50) !== P.hash("1234", "0123456789abcdee", 50));

/* A damaged store never locks anybody out: a PIN that could not be entered counts as none */
var good = { s: "0123456789abcdef", h: wanted("1234", "0123456789abcdef", 10), n: 10 };
[["not JSON", "{oops"], ["null", "null"], ["a number", "7"], ["pins: a text", { pins: "x" }], ["a PIN without its hash", { pins: { p1: { s: good.s } } }],
 ["a PIN: true", { pins: { p1: true } }], ["a short hash", { pins: { p1: { s: good.s, h: "abc", n: 10 } } }], ["no end of rounds", { pins: { p1: { s: good.s, h: good.h, n: 1e12 } } }],
 ["apps: a number", { pins: {}, apps: 5, tries: "x", free: 1 }]].forEach(function (c) {
    store["apl.lock"] = typeof c[1] === "string" ? c[1] : JSON.stringify(c[1]);
    var p = load(), ok = false;
    try { ok = !p.has("p1") && !p.grownUps().length && !p.settings(function () {}); } catch (e) { console.log(e.message); }
    is("damaged, " + c[0] + ": Settings opens", ok);
});
store["apl.lock"] = JSON.stringify({ pins: { p1: good }, apps: [] });
is("a sound one is kept", load().has("p1"));
process.exit(errors ? 1 : 0);
