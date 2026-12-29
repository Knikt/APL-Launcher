/* ============================================================
   ws.js: a small WebSocket (RFC 6455) on Node's own modules, for the launcher's LG service.
   Two users: Phone Music (phonemusic.js, the server a phone connects to) and Home alerts (homealerts.js, the
   client of Home Assistant). Text messages only, every size bounded: what comes from the network never decides how
   much memory the TV gives it.
   ============================================================ */
"use strict";

var crypto = require("crypto");
var http = require("http");
var https = require("https");

var GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

function sha(key) { return crypto.createHash("sha1").update(key + GUID).digest("base64"); }

/* o: { client (this side masks what it sends), max (bytes in one message), idle (ms of silence before it closes),
        text(conn, string), closed(conn) } */
function Conn(socket, o) {
    var self = this;
    this.socket = socket;
    this.client = !!o.client;
    this.max = o.max || 65536;
    this.open = true;
    this.buf = Buffer.alloc(0);
    this.parts = [];
    this.size = 0;
    this.text = o.text;
    socket.setNoDelay(true);
    socket.setTimeout(o.idle || 70000, function () { self.kill(); });
    socket.on("data", function (d) {
        if (!self.open) return;
        self.buf = self.buf.length ? Buffer.concat([self.buf, d]) : d;
        self.read();
    });
    socket.on("error", function () {});
    socket.on("end", function () { self.kill(); });               // the other side left without a word: Node keeps its half open
    socket.on("close", function () {
        self.open = false;
        self.buf = Buffer.alloc(0);
        self.parts = [];
        if (o.closed) { var f = o.closed; o.closed = null; f(self); }
    });
}
Conn.prototype.read = function () {
    while (this.open) {
        var b = this.buf;
        if (b.length < 2) return;
        var fin = !!(b[0] & 0x80), op = b[0] & 0x0f, masked = !!(b[1] & 0x80), n = b[1] & 0x7f, at = 2;
        if (n === 126) { if (b.length < 4) return; n = b.readUInt16BE(2); at = 4; }
        else if (n === 127) { if (b.length < 10) return; n = b.readUInt32BE(2) * 4294967296 + b.readUInt32BE(6); at = 10; }
        // A client masks everything it sends, a server never does; extensions were not agreed on; a control frame is short
        if (masked === this.client || (b[0] & 0x70) || (op > 7 && (n > 125 || !fin)) || n + this.size > this.max) { this.kill(); return; }
        var need = at + (masked ? 4 : 0) + n;
        if (b.length < need) return;
        var data = Buffer.from(b.slice(at + (masked ? 4 : 0), need));
        if (masked) for (var i = 0; i < n; i++) data[i] ^= b[at + (i & 3)];
        this.buf = b.slice(need);
        if (op === 8) { this.close(); return; }
        if (op === 9) { this.frame(10, data); continue; }
        if (op === 10) continue;
        if ((op === 0) !== this.parts.length > 0 || op > 1) { this.kill(); return; }         // text, or the rest of one
        this.parts.push(data);
        this.size += n;
        if (this.parts.length > 256) { this.kill(); return; }
        if (!fin) continue;
        var text = Buffer.concat(this.parts).toString("utf8");
        this.parts = [];
        this.size = 0;
        try { this.text(this, text); } catch (e) { this.kill(); return; }                    // not the messages expected
    }
};
Conn.prototype.frame = function (op, data) {
    if (!this.open || this.socket.destroyed) return;
    // The other side stopped reading: nothing piles up for it here
    if (this.socket.bufferSize > 4194304 || this.socket.writableLength > 4194304) { this.kill(); return; }
    var n = data.length, head, bit = this.client ? 0x80 : 0;
    if (n < 126) { head = Buffer.alloc(2); head[1] = bit | n; }
    else if (n < 65536) { head = Buffer.alloc(4); head[1] = bit | 126; head.writeUInt16BE(n, 2); }
    else { head = Buffer.alloc(10); head[1] = bit | 127; head.writeUInt32BE(0, 2); head.writeUInt32BE(n, 6); }
    head[0] = 0x80 | op;
    if (!this.client) { this.socket.write(Buffer.concat([head, data])); return; }
    var mask = crypto.randomBytes(4), body = Buffer.alloc(n);
    for (var i = 0; i < n; i++) body[i] = data[i] ^ mask[i & 3];
    this.socket.write(Buffer.concat([head, mask, body]));
};
Conn.prototype.send = function (text) { this.frame(1, Buffer.from(String(text), "utf8")); };
Conn.prototype.ping = function () { this.frame(9, Buffer.alloc(0)); };
/* Said politely, then cut if the other side does not answer */
Conn.prototype.close = function () {
    if (!this.open) return;
    this.frame(8, Buffer.alloc(0));
    this.open = false;
    try { this.socket.end(); } catch (e) {}
    var s = this.socket;
    setTimeout(function () { try { s.destroy(); } catch (e) {} }, 1500);
};
Conn.prototype.kill = function () { this.open = false; try { this.socket.destroy(); } catch (e) {} };

/* The server's side: an "upgrade" request of Node's http server becomes a Conn. null: not a WebSocket. */
function accept(req, socket, head, o) {
    var key = String(req.headers["sec-websocket-key"] || "");
    if (!/^[A-Za-z0-9+\/=]{16,64}$/.test(key) || !/websocket/i.test(String(req.headers.upgrade || ""))) { socket.destroy(); return null; }
    socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + sha(key) + "\r\n\r\n");
    var c = new Conn(socket, o);
    if (head && head.length) socket.unshift(head);
    return c;
}

/* The client's side: url is http(s)://host[:port]/path. done(error, conn) once. A certificate is checked as
   the launcher's page checks it: Home Assistant's token goes through here. */
function connect(url, o, done) {
    var secure = /^https:/i.test(url), key = crypto.randomBytes(16).toString("base64"), over = false, req;
    function end(err, c) { if (over) return; over = true; clearTimeout(timer); done(err, c); }
    var timer = setTimeout(function () { end(new Error("timeout")); try { req.abort(); } catch (e) {} }, o.wait || 8000);
    try {
        var u = new URL(url);
        req = (secure ? https : http).request({
            hostname: u.hostname, port: u.port || (secure ? 443 : 80), path: u.pathname + u.search, agent: false,
            headers: { Connection: "Upgrade", Upgrade: "websocket", "Sec-WebSocket-Version": "13", "Sec-WebSocket-Key": key }
        });
    } catch (e) { end(e); return; }
    req.on("upgrade", function (res, socket, head) {
        if (over || res.headers["sec-websocket-accept"] !== sha(key)) { socket.destroy(); end(new Error("not a WebSocket")); return; }
        o.client = true;
        var c = new Conn(socket, o);
        end(null, c);
        if (head && head.length) socket.unshift(head);        // its first words can come with the answer: after done(), which reads them
    });
    req.on("response", function (res) { res.resume(); end(new Error("HTTP " + res.statusCode)); });
    req.on("error", function (e) { end(e); });
    req.end();
}

module.exports = { accept: accept, connect: connect, Conn: Conn };
