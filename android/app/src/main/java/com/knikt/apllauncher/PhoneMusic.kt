package com.knikt.apllauncher

import android.content.Context
import android.os.Build
import android.provider.Settings
import android.util.Base64
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.EOFException
import java.io.IOException
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.ScheduledThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/* Phone Music (2.0): what plays on a paired phone (the APL Remote app), for the launcher's page and for the bubble
   over the apps (Island.kt). The same server as Samsung's (overlay/PhoneMusic.cs) and LG's
   (webos/service/phonemusic.js), on port 8770, on the home network only:
     /phone  a phone: a challenge, the HMAC-SHA256 proof that it has its key (never sent), then "art", "now", "stop".
             The TV sends it "cmd" (play, pause, next...).
     /info   this device's name, for APL Remote looking for TVs on the Wi-Fi
   The pages (launcher/js/nowplaying.js) are reached through the bridge (Bridge.phoneMusic, event "phoneMusic").
   Off until the launcher turns it on (Settings, Remote and Devices, Phone Music): no server, no thread. On, it waits
   for a connection and pings a connected phone every 25 s, nothing else.
   Each phone has its own key, given only while the launcher shows "Add a Phone" (5 minutes at most), so one can be
   forgotten alone. Everything that comes in is bounded: sizes, times, number of connections and messages. */
object PhoneMusic {
    private const val TAG = "APL"
    private const val MAX_PHONES = 8
    private const val MAX_CONNS = 12
    private const val PER_ADDRESS = 4
    private const val CODE_TRIES = 6
    private const val PAIR_MS = 5 * 60_000L
    private const val CODE_MS = 2 * 60_000L
    private const val HELLO_MS = 10_000L
    private const val GRACE_MS = 6_000L
    private const val PING_MS = 25_000L
    private const val ART_MAX = 400_000
    private const val ARTS_KEPT = 20
    private const val SMALL = 4096
    private const val BIG = ART_MAX + 4096
    private const val DAY = 86_400_000L
    private val COMMANDS = setOf("play", "pause", "playpause", "next", "prev", "seek", "vol+", "vol-")
    private val HEX = Regex("^[0-9a-f]{6,40}$")
    private val COLOR = Regex("^#[0-9a-fA-F]{6}$")

    internal var port = 8770
    internal var address: InetAddress? = null                  // both changed by the tests only

    /** What plays, rebuilt from the fields the launcher knows, each one bounded. */
    class Song(val title: String, val artist: String, val album: String, val app: String, val appName: String, val art: String, val color: String,
               val dur: Long, val pos: Long, val at: Long, val speed: Double, val playing: Boolean) {
        fun json(): JSONObject = JSONObject().put("title", title).put("artist", artist).put("album", album).put("app", app).put("appName", appName)
            .put("art", art).put("color", color).put("dur", dur).put("pos", pos).put("at", at).put("speed", speed).put("playing", playing)
    }
    private class Paired(val id: String, var name: String, val key: String, var at: Long)
    private class Pairing(val key: String) {
        val until = now() + PAIR_MS
        var code = ""; var name = ""; var codeAt = 0L; var tries = 0
        var from: Conn? = null
        var end: ScheduledFuture<*>? = null
    }
    /** A page of the launcher: the Home Screen, the Control Center over an app, or the bubble alone (Island.kt). */
    private class Page(val alone: Boolean, val send: (String) -> Unit) { var active = true; var art = "" }

    private val lock = Any()                                   // everything below
    private val conns = ArrayList<Conn>()
    private val phones = ArrayList<Paired>()
    private val pages = LinkedHashMap<Any, Page>()
    private val arts = LinkedHashMap<String, String>()         // the last covers, base64
    private val random = SecureRandom()
    private val sockets = AtomicInteger(0)
    private var server: ServerSocket? = null
    private var pings: ScheduledFuture<*>? = null
    private var pair: Pairing? = null
    private var shown: Song? = null
    private var lastSong = ""
    private var problem = ""
    private var name = "Android TV"
    private var on = false
    private var keep: (String) -> Unit = {}

    /** Show Over Apps, and not Do Not Disturb: a new song may show over the app in front. */
    @Volatile var over = true
        private set
    /** A new song or a pause, while no page of the launcher is on screen (Island.kt). */
    @Volatile var onSong: (() -> Unit)? = null

    /* Pings, the end of a pairing, a phone gone: one thread, which ends when none of them is waiting */
    private val later by lazy {
        ScheduledThreadPoolExecutor(1) { r -> Thread(r, "phone-music-timer").apply { isDaemon = true } }.apply {
            setKeepAliveTime(5, TimeUnit.SECONDS)
            allowCoreThreadTimeOut(true)
            removeOnCancelPolicy = true
        }
    }
    private fun after(ms: Long, what: () -> Unit) = later.schedule({ synchronized(lock) { what() } }, ms, TimeUnit.MILLISECONDS)

    /** Once, from MainActivity: what was set and the paired phones, and the server if it was on. */
    fun start(ctx: Context) {
        val app = ctx.applicationContext
        Thread({
            val p = app.getSharedPreferences("phoneMusic", Context.MODE_PRIVATE)
            val set = try { Settings.Global.getString(app.contentResolver, "device_name") } catch (e: Exception) { null }
            begin(p.getString("state", "") ?: "", if (set.isNullOrBlank()) Build.MODEL else set) { p.edit().putString("state", it).apply() }
        }, "phone-music-start").start()
    }
    internal fun begin(state: String, deviceName: String, save: (String) -> Unit) {
        synchronized(lock) {
            if (server != null) return
            keep = save
            name = clean(deviceName, 60).ifEmpty { "Android TV" }
            try {
                if (state.isNotEmpty()) {
                    val o = JSONObject(state)
                    on = o.optBoolean("on"); over = o.optBoolean("over", true)
                    val list = o.optJSONArray("phones") ?: JSONArray()
                    phones.clear()
                    for (i in 0 until minOf(list.length(), MAX_PHONES)) {
                        val x = list.optJSONObject(i) ?: continue
                        if (x.optString("key").length >= 12) phones.add(Paired(x.optString("id"), x.optString("name"), x.optString("key"), x.optLong("at")))
                    }
                }
            } catch (e: Exception) { note("settings: " + e.message) }
            if (on) open()
        }
    }
    private fun save() {
        val list = JSONArray()
        phones.forEach { list.put(JSONObject().put("id", it.id).put("name", it.name).put("key", it.key).put("at", it.at)) }
        keep(JSONObject().put("on", on).put("over", over).put("phones", list).toString())
    }

    // ---------- on and off (inside the lock) ----------
    private fun open() {
        if (server != null) return
        problem = ""
        try {
            val s = ServerSocket()
            s.reuseAddress = true
            s.bind(if (address == null) InetSocketAddress(port) else InetSocketAddress(address, port), 8)
            server = s
            Thread({ accept(s) }, "phone-music").apply { isDaemon = true; start() }
            note("listening on $port")
        } catch (e: Exception) { problem = "port"; note("port $port: " + e.message) }
    }
    private fun close() {
        val s = server ?: return
        endPairing()
        server = null
        try { s.close() } catch (e: Exception) {}
        pings?.cancel(false)
        pings = null
        ArrayList(conns).forEach { it.song = null; it.close() }
        conns.clear()
        arts.clear()
        show()
        note("stopped")
    }

    // ---------- the pages ----------
    /** What a page of the launcher says (nowplaying.js, through Bridge.phoneMusic). */
    fun fromPage(who: Any, alone: Boolean, text: String, send: (String) -> Unit) {
        val m = try { JSONObject(text) } catch (e: Exception) { return }
        synchronized(lock) {
            when (m.optString("t")) {
                "set" -> {
                    val want = m.optBoolean("on"); val o = m.optBoolean("over", true)
                    val changed = want != on || o != over
                    on = want; over = o
                    if (changed) save()
                    if (on) open() else close()
                    tellStatus()
                }
                "listen" -> { pages[who] = Page(alone, send); greet(pages[who]!!) }
                "cmd" -> command(m.optString("do"), num(m, "pos", DAY))
                "pairing" -> if (m.optBoolean("on")) startPairing() else if (pair != null) { endPairing(); tellStatus() }
                "forget" -> forget(m.optString("id"))
            }
        }
    }
    /** A page comes on screen (it gets the state again) or leaves it (nothing is sent to it any more). */
    fun front(who: Any, visible: Boolean) {
        synchronized(lock) {
            val p = pages[who] ?: return
            if (p.active == visible) return
            p.active = visible
            if (visible) greet(p) else noPage()
        }
    }
    fun forgetPage(who: Any) { synchronized(lock) { if (pages.remove(who) != null) noPage() } }
    private fun noPage() { if (pages.values.none { it.active && !it.alone }) { if (pair != null) endPairing() } }      // the panel with the code went with it
    private fun greet(p: Page) {
        // The bubble over the apps opens for a song it already showed: it starts again from nothing
        if (p.alone) p.send("{\"t\":\"stop\"}")
        p.send(status())
        if (shown != null) sendSong(p)
    }
    private fun tell(json: String) { pages.values.forEach { if (it.active) it.send(json) } }
    private fun tellStatus() { if (pages.values.any { it.active }) tell(status()) }
    private fun status(): String {
        val list = JSONArray()
        phones.forEach { p -> list.put(JSONObject().put("id", p.id).put("name", p.name).put("at", p.at).put("connected", conns.any { it.phone === p })) }
        val o = JSONObject().put("t", "status").put("on", server != null).put("host", lanAddress()).put("port", port).put("name", name).put("phones", list)
        if (problem.isNotEmpty()) o.put("error", problem)
        o.put("pairing", pair?.let { JSONObject().put("key", it.key).put("left", maxOf(0L, it.until - now())) } ?: JSONObject.NULL)
        return o.toString()
    }
    /** The cover goes to a page once, just before the first song that has it. */
    private fun sendSong(p: Page) {
        val s = shown
        if (s == null) { p.send("{\"t\":\"stop\"}"); return }
        val jpg = arts[s.art]
        if (jpg != null && p.art != s.art) { p.art = s.art; p.send(JSONObject().put("t", "art").put("id", s.art).put("jpg", jpg).toString()) }
        p.send(JSONObject().put("t", "now").put("now", s.json()).toString())
    }

    // ---------- what plays: the phone that plays, else the last one that did ----------
    private fun pick(): Conn? {
        var best: Conn? = null
        for (c in conns) {
            val s = c.song ?: continue
            val b = best?.song
            if (b == null || (s.playing && !b.playing) || (s.playing == b.playing && c.songAt > best!!.songAt)) best = c
        }
        return best
    }
    private fun show() {
        val was = shown
        shown = pick()?.song
        val s = shown
        if (s == null && was == null) return
        pages.values.forEach { if (it.active) sendSong(it) }
        val key = if (s == null) "" else s.app + "|" + s.title + "|" + s.artist + "|" + s.playing
        if (key == lastSong) return
        lastSong = key
        if (s != null && pages.values.none { it.active && !it.alone }) onSong?.invoke()
    }
    private fun command(what: String, pos: Long) {
        if (what in COMMANDS) pick()?.send(JSONObject().put("t", "cmd").put("do", what).put("pos", pos).toString())
    }
    /** One phone, or "*" for all: its key is gone and it is cut. */
    private fun forget(id: String) {
        val gone = phones.filter { id == "*" || it.id == id }
        if (gone.isEmpty()) return
        phones.removeAll(gone)
        ArrayList(conns).forEach { if (it.phone in gone) { it.song = null; it.phone = null; it.close() } }
        save()
        show()
        tellStatus()
    }

    // ---------- pairing (inside the lock) ----------
    private fun startPairing() {
        endPairing()
        if (server == null) return
        val p = Pairing(newKey(20))
        pair = p
        p.end = after(PAIR_MS) { if (pair === p) { endPairing(); tellStatus() } }
        tellStatus()
    }
    private fun endPairing() { pair?.end?.cancel(false); pair = null }
    private fun addPhone(title: String, key: String): Paired? {
        if (phones.size >= MAX_PHONES) {
            // The one not seen for the longest time makes room
            val old = phones.filter { p -> conns.none { it.phone === p } }.minByOrNull { it.at } ?: return null
            phones.remove(old)
        }
        val p = Paired(newKey(8), title.ifEmpty { "?" }, key, now())
        phones.add(p)
        endPairing()
        save()
        note("a phone was added")
        tell(JSONObject().put("t", "paired").put("phone", p.name).toString())
        tellStatus()
        return p
    }
    /** A phone with no key: {"t":"pair","name"} shows 4 digits in the launcher's panel, {"t":"pair","code"} sends them
     *  back for a key. False: it is sent away. */
    private fun askCode(c: Conn, m: JSONObject): Boolean {
        val typed = m.optString("code").take(12)
        val p = pair
        if (p == null) { c.send("{\"t\":\"denied\",\"why\":\"Add a Phone is not open on the TV\"}"); return false }
        val waiting = p.code.isNotEmpty() && now() - p.codeAt < CODE_MS
        if (typed.isEmpty()) {
            // One code at a time: a second phone waits for the first one to finish
            if (p.from != null && p.from !== c && p.from!!.open && waiting) { c.send("{\"t\":\"denied\"}"); return false }
            p.code = (1000 + random.nextInt(9000)).toString()
            p.codeAt = now()
            p.from = c
            p.name = clean(m.optString("name"), 60)
            c.deadline(CODE_MS)
            c.send("{\"t\":\"code\"}")
            tell(JSONObject().put("t", "code").put("code", p.code).put("phone", p.name).toString())
            return true
        }
        if (p.from === c && waiting && same(typed, p.code)) {
            val added = addPhone(p.name, newKey(20))
            c.deadline(HELLO_MS)
            c.send(if (added == null) "{\"t\":\"denied\"}" else JSONObject().put("t", "key").put("key", added.key).put("tv", name).toString())
            return added != null
        }
        c.send("{\"t\":\"badcode\"}")
        // Somebody is guessing: a new code has to be asked for on the TV
        if (++p.tries >= CODE_TRIES) { endPairing(); tellStatus(); return false }
        return p.from === c && waiting
    }

    // ---------- the server ----------
    private fun accept(s: ServerSocket) {
        while (true) {
            val socket = try { s.accept() } catch (e: Exception) { return }
            // The home network only: a phone outside it (a router's port opened by mistake) is refused
            val a = socket.inetAddress
            if (!(a.isSiteLocalAddress || a.isLoopbackAddress || a.isLinkLocalAddress) || sockets.get() >= MAX_CONNS + 4) {
                try { socket.close() } catch (e: Exception) {}
                continue
            }
            sockets.incrementAndGet()
            Thread({ try { serve(socket) } finally { sockets.decrementAndGet() } }, "phone").apply { isDaemon = true; start() }
        }
    }
    private fun serve(socket: Socket) {
        val c = try { Conn(socket) } catch (e: Exception) { try { socket.close() } catch (x: Exception) {}; return }
        try {
            c.deadline(HELLO_MS)
            if (!c.handshake()) return
            synchronized(lock) {
                val open = conns.filter { it.open }
                if (server == null || open.size >= MAX_CONNS || open.count { it.from == c.from } >= PER_ADDRESS) return
                conns.add(c)
            }
            c.send("{\"t\":\"challenge\",\"n\":\"${c.challenge}\"}")
            while (true) {
                val m = JSONObject(c.read() ?: break)
                if (!synchronized(lock) { onPhone(c, m) }) break
            }
        } catch (e: Throwable) {                               // cut, too slow, or not the messages expected (nested too deep: an Error)
        } finally {
            c.close()
            synchronized(lock) { gone(c) }
        }
    }
    private fun onPhone(c: Conn, m: JSONObject): Boolean {
        if (server == null || !c.allowed()) return false
        val t = m.optString("t")
        if (c.phone == null) {
            if (t == "pair") return askCode(c, m)
            val proof = m.optString("proof").take(100).lowercase()
            var found: Paired? = null
            if (t == "hello") {
                found = phones.firstOrNull { same(proof(it.key, c.challenge), proof) }
                val p = pair
                if (found == null && p != null && same(proof(p.key, c.challenge), proof)) found = addPhone(clean(m.optString("name"), 60), p.key)
            }
            if (found == null) {
                note("a phone without a valid key was refused")
                c.send("{\"t\":\"denied\"}")
                return false
            }
            c.phone = found
            c.deadline(0)
            c.max = BIG
            c.idle = 70_000                                    // it answers a ping every 25 s
            clean(m.optString("name"), 60).let { if (it.isNotEmpty()) found.name = it }
            found.at = now()
            save()
            c.send(JSONObject().put("t", "welcome").put("tv", name).toString())
            if (pings == null) pings = later.scheduleWithFixedDelay({ synchronized(lock) { ArrayList(conns).forEach { if (it.phone != null) it.ping() } } }, PING_MS, PING_MS, TimeUnit.MILLISECONDS)
            tellStatus()
            return true
        }
        when (t) {
            "art" -> {
                // A JPEG in base64, or nothing: it goes in a page as a picture's address
                val id = m.optString("id"); val jpg = m.optString("jpg")
                if (HEX.matches(id) && jpg.length <= ART_MAX && isJpeg(jpg)) {
                    arts[id] = jpg
                    while (arts.size > ARTS_KEPT) arts.remove(arts.keys.first())
                    if (shown?.art == id) pages.values.forEach { if (it.active) sendSong(it) }        // it came after its song
                }
            }
            "now" -> { c.song = song(m); c.songAt = now(); show() }
            "stop" -> { c.song = null; show() }
        }
        return true
    }
    private fun song(m: JSONObject): Song {
        val clock = now()
        val dur = num(m, "dur", DAY)
        val speed = (m.opt("speed") as? Number)?.toDouble() ?: 1.0
        val art = m.optString("art"); val color = m.optString("color")
        var at = num(m, "at", 100_000_000_000_000L)
        // "at" is the phone's clock: one that disagrees with the TV's by more than the song itself is replaced
        if (at > clock + 2000 || clock - at > maxOf(dur, 600_000L)) at = clock
        return Song(text(m, "title", 200), text(m, "artist", 200), text(m, "album", 200), text(m, "app", 100), text(m, "appName", 60),
            if (HEX.matches(art)) art else "", if (COLOR.matches(color)) color else "",
            dur, num(m, "pos", DAY), at, if (speed > 0) minOf(speed, 4.0) else 1.0, m.opt("playing") == true)
    }
    /** A phone that changes room loses the Wi-Fi for a moment: its song stays a few seconds. */
    private fun gone(c: Conn) {
        if (c !in conns) return
        pair?.let { if (it.from === c && it.code.isNotEmpty()) { it.from = null; it.code = ""; tellStatus(); tell("{\"t\":\"code\",\"code\":\"\"}") } }
        if (c.song == null || server == null) drop(c) else after(GRACE_MS) { drop(c) }
    }
    private fun drop(c: Conn) {
        if (!conns.remove(c)) return
        if (conns.none { it.phone != null }) { pings?.cancel(false); pings = null }
        c.song = null
        val known = c.phone != null
        c.phone = null
        show()
        if (known) tellStatus()
    }

    // ---------- helpers ----------
    private fun note(m: String) { Log.i(TAG, "phone music: $m") }
    private fun now() = System.currentTimeMillis()
    private fun text(m: JSONObject, key: String, most: Int) = clean(m.opt(key) as? String ?: "", most)
    private fun num(m: JSONObject, key: String, most: Long): Long {
        val d = (m.opt(key) as? Number)?.toDouble() ?: 0.0
        return if (d > 0) minOf(d, most.toDouble()).toLong() else 0L
    }
    /** One line, no control character, never longer than the bubble can use, never half of an emoji. */
    private fun clean(text: String, most: Int): String {
        val s = StringBuilder()
        var space = true
        var i = 0
        while (i < text.length && s.length < most) {
            val ch = text[i++]
            if (ch <= ' ' || ch == '\u007f' || ch == '\u2028' || ch == '\u2029') { if (!space) s.append(' '); space = true; continue }
            space = false
            if (ch.isHighSurrogate()) {
                if (i >= text.length || !text[i].isLowSurrogate() || s.length + 2 > most) break
                s.append(ch).append(text[i++])
            } else if (!ch.isLowSurrogate()) s.append(ch)
        }
        return s.toString().trim()
    }
    /** Without a regular expression over 400 000 characters: Android's goes through them one stack frame at a time on some versions. */
    private fun isJpeg(s: String): Boolean {
        if (!s.startsWith("/9j/") || s.length < 8) return false
        val end = s.length - (if (s.endsWith("==")) 2 else if (s.endsWith("=")) 1 else 0)
        for (i in 0 until end) { val c = s[i]; if (!(c in 'A'..'Z' || c in 'a'..'z' || c in '0'..'9' || c == '+' || c == '/')) return false }
        return true
    }
    private fun hex(b: ByteArray): String { val s = StringBuilder(); for (x in b) { val v = x.toInt() and 255; s.append("0123456789abcdef"[v shr 4]).append("0123456789abcdef"[v and 15]) }; return s.toString() }
    private fun same(a: String, b: String) = MessageDigest.isEqual(a.toByteArray(), b.toByteArray())
    private fun proof(key: String, challenge: String): String {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(key.toByteArray(), "HmacSHA256"))
        return hex(mac.doFinal(challenge.toByteArray()))
    }
    /** APL Remote is not a web page and names no site. A page of any site open on the same network could try this address:
     *  its browser says which site it comes from, and only this device's own address, by its numbers, is let in. */
    private fun ownOrigin(origin: String?, host: String): Boolean {
        if (origin == null) return true
        val m = Regex("^(?:https?|wss?)://([0-9.]+)(?::\\d+)?/?$").find(origin) ?: return false
        return m.groupValues[1] == host.substringBefore(':')
    }
    private fun bytes(n: Int) = ByteArray(n).also { random.nextBytes(it) }
    private fun newKey(n: Int): String {
        val letters = "abcdefghijkmnpqrstuvwxyz23456789"           // 32 of them, none that reads like another
        return bytes(n).joinToString("") { letters[it.toInt() and 31].toString() }
    }
    private fun lanAddress(): String = try {
        NetworkInterface.getNetworkInterfaces().toList().filter { it.isUp && !it.isLoopback }
            .flatMap { it.inetAddresses.toList() }.filterIsInstance<Inet4Address>()
            .firstOrNull { it.isSiteLocalAddress }?.hostAddress ?: ""
    } catch (e: Exception) { "" }

    /** One phone's WebSocket (RFC 6455, server side): text, ping, pong, close. */
    private class Conn(private val socket: Socket) {
        val from: InetAddress = socket.inetAddress
        val challenge = hex(bytes(16))
        var phone: Paired? = null
        var song: Song? = null
        var songAt = 0L
        var max = SMALL                                        // bytes in one message, fragments together
        @Volatile var idle = (CODE_MS + 10_000).toInt()        // a code being typed is a silence; deadline() cuts the rest
        @Volatile var open = true
            private set
        private var until = 0L
        private var since = 0L
        private var count = 0
        private val input = socket.getInputStream()
        private val output = socket.getOutputStream()
        private val buf = ByteArray(8192)
        private var at = 0
        private var end = 0

        init { socket.tcpNoDelay = true }

        /** How long it may stay without having proved who it is (0: it has). */
        fun deadline(ms: Long) { until = if (ms > 0) System.nanoTime() / 1_000_000 + ms else 0L }
        /** A song says a few words when it changes: more than 80 messages in 10 s is not a song. */
        fun allowed(): Boolean {
            val t = now()
            if (t - since > 10_000 || t < since) { since = t; count = 0 }
            return ++count <= 80
        }

        private fun fill(): Boolean {
            var wait = idle.toLong()
            if (until != 0L) {
                val left = until - System.nanoTime() / 1_000_000
                if (left <= 0) throw IOException("too slow")
                wait = minOf(wait, left)
            }
            socket.soTimeout = wait.toInt()
            at = 0
            end = input.read(buf)
            return end > 0
        }
        private fun next(): Int = if (at < end || fill()) buf[at++].toInt() and 255 else -1
        private fun need(): Int { val b = next(); if (b < 0) throw EOFException(); return b }

        fun handshake(): Boolean {
            var left = 8192
            fun line(): String {
                val s = StringBuilder()
                while (true) {
                    val b = need()
                    if (--left < 0) throw IOException("header too long")
                    if (b == '\n'.code) return s.toString()
                    if (b != '\r'.code) s.append(b.toChar())
                }
            }
            val first = line().split(" ")
            val path = first.getOrElse(1) { "" }
            var key = ""; var origin: String? = null; var host = ""
            while (true) {
                val l = line()
                if (l.isEmpty()) break
                if (l.startsWith("Sec-WebSocket-Key:", ignoreCase = true)) key = l.substring(18).trim()
                else if (l.startsWith("Origin:", ignoreCase = true)) origin = l.substring(7).trim()
                else if (l.startsWith("Host:", ignoreCase = true)) host = l.substring(5).trim()
            }
            if (key.isEmpty() || path != "/phone" || !ownOrigin(origin, host)) {
                // APL Remote looking for TVs on the network: this device's name, nothing else
                val body = (if (first[0] == "GET" && path == "/info") JSONObject().put("app", "apl-launcher").put("v", 1).put("platform", "android").put("name", name).toString() else "").toByteArray()
                output.write(("HTTP/1.1 " + (if (body.isNotEmpty()) "200 OK" else "404 Not Found") + "\r\nContent-Type: application/json\r\nContent-Length: ${body.size}\r\nConnection: close\r\n\r\n").toByteArray() + body)
                output.flush()
                return false
            }
            val accept = Base64.encodeToString(MessageDigest.getInstance("SHA-1").digest((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").toByteArray()), Base64.NO_WRAP)
            output.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: $accept\r\n\r\n".toByteArray())
            output.flush()
            return true
        }

        fun send(text: String) = frame(1, text.toByteArray())
        fun ping() = frame(9, ByteArray(0))
        private fun frame(opcode: Int, payload: ByteArray) {
            if (!open) return
            try {
                val n = payload.size
                val f = ByteArrayOutputStream(n + 10)
                f.write(0x80 or opcode)
                if (n < 126) f.write(n)
                else if (n < 65536) { f.write(126); f.write(n ushr 8); f.write(n and 255) }
                else { f.write(127); for (s in 56 downTo 0 step 8) f.write(((n.toLong() ushr s) and 255).toInt()) }
                f.write(payload)
                synchronized(output) { output.write(f.toByteArray()); output.flush() }
            } catch (e: Exception) { close() }
        }

        /** The next text message; null when it closed. Anything outside the protocol or its bounds throws, which cuts it. */
        fun read(): String? {
            var message: ByteArrayOutputStream? = null
            while (true) {
                val b0 = next()
                if (b0 < 0) return null
                val b1 = need()
                val opcode = b0 and 15
                var n = (b1 and 127).toLong()
                if (n == 126L) n = ((need() shl 8) or need()).toLong()
                else if (n == 127L) { n = 0; repeat(8) { n = (n shl 8) or need().toLong() } }
                val fin = b0 and 0x80 != 0
                if (b1 and 0x80 == 0 || b0 and 0x70 != 0 || (opcode > 7 && (n > 125 || !fin)) || n < 0 || n + (message?.size() ?: 0) > max) throw IOException("frame")
                val mask = IntArray(4) { need() }
                val payload = ByteArray(n.toInt())
                for (i in payload.indices) payload[i] = (need() xor mask[i and 3]).toByte()
                if (opcode == 8) { frame(8, ByteArray(0)); return null }
                if (opcode == 9) { frame(10, payload); continue }
                if (opcode == 10) continue
                if (opcode > 1 || (opcode == 0) != (message != null)) throw IOException("opcode")
                if (message == null) message = ByteArrayOutputStream()
                message.write(payload)
                if (fin) return String(message.toByteArray(), Charsets.UTF_8)
            }
        }

        /** What was sent leaves first, then the socket closes. */
        fun close() {
            if (!open) return
            open = false
            try { socket.shutdownOutput() } catch (e: Exception) {}
            try { socket.close() } catch (e: Exception) {}
        }
    }
}
