package com.knikt.apllauncher

import android.app.ActivityManager
import android.app.Application
import android.app.ApplicationExitInfo
import android.content.Context
import android.os.Build
import android.os.Process
import android.os.SystemClock
import android.util.Log
import android.annotation.TargetApi
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.File
import java.io.FileOutputStream
import java.util.Locale
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/* (2.1.2) What the app knows after it stopped without warning, for the page's box (js/crash.js), as in APL TV:
   - an error no part of the app caught: written to crash.json as it happens, then Android closes the app as it always did;
   - the Home Screen's page stopped by Android, or crashed, while in front (MainActivity.pageGone);
   - Android 11 and later: why Android ended the app last time (memory, a crash in a system part, no answer).
   The page reads it at start-up (crashReport) and clears it once that stop was dealt with (crashDone). Nothing is sent
   from here: the page asks the person first. */
class App : Application() {
    override fun onCreate() { super.onCreate(); Crash.install(this) }
}

object Crash {
    private const val FILE = "crash.json"
    private const val PREFS = "crash"
    @Volatile private var page: JSONObject? = null
    @Volatile private var answeredAt = 0L

    /* Written on a thread of its own, one note after the other: a slow TV's disk must not hold the launcher as it leaves the screen */
    private val notes = Executors.newSingleThreadExecutor { r -> Thread(r, "apl-notes").apply { isDaemon = true } }
    @Volatile private var leftBefore: java.util.concurrent.Future<Long>? = null

    fun install(app: Application) {
        leftBefore = notes.submit<Long> {
            val sp = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val t = sp.getLong("leftAt", 0L)
            if (t > 0L) sp.edit().remove("leftAt").commit()
            t
        }
        val before = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, e ->
            try {
                val o = JSONObject()
                o.put("at", System.currentTimeMillis())
                o.put("error", ("thread " + thread.name + "\n" + Log.getStackTraceString(e).ifEmpty { e.toString() }).take(5000))
                o.put("memory", memory(app))
                FileOutputStream(File(app.filesDir, FILE)).use { f -> f.write(o.toString().toByteArray()); f.fd.sync() }
            } catch (ignored: Throwable) {}
            if (before != null) before.uncaughtException(thread, e) else { Process.killProcess(Process.myPid()); System.exit(10) }
        }
    }

    /* The Home Screen left the screen or came back to it: kept at once, the page's own note reaches the disk later */
    fun onScreen(ctx: Context, on: Boolean) {
        val app = ctx.applicationContext
        val now = System.currentTimeMillis()
        notes.execute {
            try {
                val e = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                if (on) e.remove("leftAt").commit() else e.putLong("leftAt", now).commit()
            } catch (ignored: Exception) {}
        }
    }

    fun pageStopped(crashed: Boolean) { page = JSONObject().put("crashed", crashed).put("at", System.currentTimeMillis()) }

    /* { crash, page, exit, left, boot, memory }, each one only when there is one */
    fun report(ctx: Context): String {
        val o = JSONObject()
        try {
            val f = File(ctx.filesDir, FILE)
            if (f.exists() && f.length() < 200_000) try { o.put("crash", JSONObject(f.readText())) } catch (e: Exception) { f.delete() }
            page?.let { o.put("page", it) }
            if (Build.VERSION.SDK_INT >= 30) lastExit(ctx)?.let { o.put("exit", it) }
            val left = try { leftBefore?.get(3, TimeUnit.SECONDS) ?: 0L } catch (e: Exception) { 0L }
            if (left > 0L) o.put("left", left)
            o.put("boot", System.currentTimeMillis() - SystemClock.elapsedRealtime())
            o.put("memory", memory(ctx))
        } catch (e: Exception) { Log.w(Web.TAG, "crash report: $e") }
        return o.toString()
    }

    fun done(ctx: Context) {
        File(ctx.filesDir, FILE).delete()
        page = null
        leftBefore = null
        val now = System.currentTimeMillis()
        answeredAt = now
        val app = ctx.applicationContext
        notes.execute { try { app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putLong("exitSeen", now).commit() } catch (ignored: Exception) {} }
    }

    /* The app's own last lines in Android's log (an app reads its own only), the ones of the run before included.
       Asked for when a report is made, never at start-up. */
    fun log(): String {
        val out = JSONArray()
        val t = Thread {
            try {
                val p = ProcessBuilder("logcat", "-d", "-v", "time", "-t", "400", "-s", Web.TAG + ":V", "AndroidRuntime:E").redirectErrorStream(true).start()
                val lines = p.inputStream.bufferedReader().readLines().filter { it.isNotBlank() && !it.startsWith("---------") }.takeLast(60)
                synchronized(out) { lines.forEach { out.put(it.take(300)) } }
            } catch (e: Exception) { synchronized(out) { out.put("no log: $e") } }
        }
        t.isDaemon = true
        t.start()
        t.join(1500)
        return synchronized(out) { out.toString() }
    }

    @TargetApi(30)
    private fun lastExit(ctx: Context): JSONObject? {
        try {
            val am = ctx.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
            val seen = maxOf(answeredAt, ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getLong("exitSeen", 0L))
            // The app itself, not its page's processes
            val x = am.getHistoricalProcessExitReasons(null, 0, 8).firstOrNull { it.processName == ctx.packageName } ?: return null
            if (x.timestamp <= seen) return null
            val o = JSONObject().put("at", x.timestamp)
            normal(x.reason)?.let { return o.put("normal", it) }
            o.put("reason", reason(x.reason))
            x.description?.let { o.put("desc", it) }
            o.put("importance", x.importance)
            val trace = try {
                if (x.reason == ApplicationExitInfo.REASON_ANR) x.traceInputStream?.use { frozen(it.bufferedReader()) }
                else if (x.reason == ApplicationExitInfo.REASON_CRASH_NATIVE && Build.VERSION.SDK_INT >= 31) x.traceInputStream?.use { Tombstone.read(it.readBytes()) }
                else null
            } catch (e: Throwable) { "trace not read: " + e.javaClass.simpleName }
            if (trace != null) o.put("trace", trace)
            return o
        } catch (e: Exception) { return null }
    }

    private fun normal(r: Int): String? = when (r) {
        1 -> "the app quit"                       // REASON_EXIT_SELF
        10, 11 -> "stopped by the person"         // REASON_USER_REQUESTED, REASON_USER_STOPPED
        12 -> "a part it needs was updated"       // REASON_DEPENDENCY_DIED: Android's own page viewer, most of the time
        15 -> "the app changed"                   // REASON_PACKAGE_STATE_CHANGE
        16 -> "the app was updated"               // REASON_PACKAGE_UPDATED
        else -> null
    }
    private fun reason(r: Int): String = when (r) {
        2 -> "signaled"
        3 -> "low memory"
        4 -> "crash"
        5 -> "native crash"
        6 -> "not responding"
        7 -> "failed to start"
        8 -> "a permission changed"
        9 -> "too much memory or processor"
        13 -> "stopped by the system"
        14 -> "frozen by the system"
        else -> "unknown"
    }

    /* Android's trace of an app that stopped answering: what it waited for, the main thread, and the thread that holds what
       the main one waits for. The frames of a library that gives no names are counted. */
    private val HEAD = Regex("^\"([^\"]*)\".*\\btid=(\\d+)")
    private val HELD = Regex("held by thread (\\d+)")
    internal fun frozen(r: BufferedReader): String? {
        val top = ArrayList<String>()
        val all = HashMap<Int, ArrayList<String>>()
        var cur: ArrayList<String>? = null
        var main: ArrayList<String>? = null
        var n = 0
        while (n++ < 80_000) {
            val line = r.readLine() ?: break
            val t = line.trim()
            if (line.startsWith("\"")) {
                val m = HEAD.find(t)
                val l = arrayListOf(t)
                cur = l
                if (m != null) { all[m.groupValues[2].toInt()] = l; if (main == null && m.groupValues[1] == "main") main = l }
            } else if (t.isEmpty()) cur = null
            else if (cur != null) {
                if (t.startsWith("| ") && !t.startsWith("| state=")) continue
                if (cur.size < (if (cur === main) 50 else 14)) cur.add(t.replace(Regex(" \\(BuildId: [0-9a-f]+\\)"), "").replace(Regex("(?<= )/\\S*/(?=[^/\\s]+)"), ""))
            } else if (t.startsWith("Subject:")) top.add(t)
        }
        val m = main ?: return null
        val b = StringBuilder()
        top.forEach { b.append(it).append('\n') }
        write(b, m)
        m.firstNotNullOfOrNull { HELD.find(it) }?.let { h -> all[h.groupValues[1].toInt()]?.takeIf { it !== m }?.let { b.append("holds it: "); write(b, it) } }
        return b.toString().take(5000)
    }
    private val NAMELESS = Regex("^native: #\\d+ pc \\S+ +.*webview.*\\(\\?\\?\\?\\)$", RegexOption.IGNORE_CASE)
    private fun write(b: StringBuilder, lines: List<String>) {
        var same = 0
        fun told() { if (same > 0) b.append("native: ").append(same).append(" frames of the WebView without a name\n"); same = 0 }
        for (s in lines) if (NAMELESS.matches(s)) same++ else { told(); b.append(s).append('\n') }
        told()
    }

    /* "Java heap 12 of 512 MB · RAM 0.4 of 1.9 GB free · Android 9 (28)" */
    fun memory(ctx: Context): String {
        val b = StringBuilder()
        try {
            val rt = Runtime.getRuntime()
            b.append("Java heap ").append((rt.totalMemory() - rt.freeMemory()) shr 20).append(" of ").append(rt.maxMemory() shr 20).append(" MB · ")
            val am = ctx.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
            val mi = ActivityManager.MemoryInfo()
            am.getMemoryInfo(mi)
            b.append(String.format(Locale.US, "RAM %.1f of %.1f GB free", mi.availMem / 1073741824.0, mi.totalMem / 1073741824.0))
            if (am.isLowRamDevice) b.append(", low-RAM device")
            b.append(" · ")
        } catch (ignored: Throwable) {}
        return b.append("Android ").append(Build.VERSION.RELEASE).append(" (").append(Build.VERSION.SDK_INT).append(")").toString()
    }
}

/* Android's tombstone of a crash in native code (Android 12 and later: a protobuf, AOSP tombstone.proto), read by hand
   into a few lines: the signal, the abort message, the crashed thread and its first frames. */
internal class Tombstone private constructor(private val b: ByteArray, private var p: Int, private val end: Int) {
    private var field = 0
    private var kind = 0
    private var from = 0
    private var to = 0
    private var num = 0L

    private fun varint(): Long {
        var v = 0L; var s = 0
        while (p < end && s < 64) { val x = b[p++].toInt() and 0xff; v = v or ((x and 0x7f).toLong() shl s); if (x and 0x80 == 0) return v; s += 7 }
        return v
    }
    private fun next(): Boolean {
        if (p >= end) return false
        val key = varint()
        field = (key ushr 3).toInt(); kind = (key and 7).toInt()
        when (kind) {
            0 -> num = varint()
            1 -> p += 8
            5 -> p += 4
            2 -> { val n = varint().toInt(); if (n < 0 || n > end - p) { p = end; return false }; from = p; to = p + n; p += n }
            else -> { p = end; return false }
        }
        return p <= end
    }
    private fun str() = String(b, from, to - from, Charsets.UTF_8)
    private fun sub() = Tombstone(b, from, to)

    companion object {
        fun read(data: ByteArray): String {
            val t = Tombstone(data, 0, data.size)
            var tid = -1L; var signal = ""; var abort = ""
            val threads = ArrayList<IntArray>()
            while (t.next()) {
                if (t.field == 6 && t.kind == 0) tid = t.num
                else if (t.field == 10 && t.kind == 2) {
                    val s = t.sub(); var name = ""; var code = ""
                    while (s.next()) { if (s.kind == 2 && s.field == 2) name = s.str() else if (s.kind == 2 && s.field == 4) code = s.str() }
                    signal = name + (if (code.isEmpty()) "" else " ($code)")
                } else if (t.field == 14 && t.kind == 2) abort = t.str().take(400)
                else if (t.field == 16 && t.kind == 2) threads.add(intArrayOf(t.from, t.to))
            }
            val o = StringBuilder("signal ").append(signal.ifEmpty { "?" }).append('\n')
            if (abort.isNotEmpty()) o.append("abort: ").append(abort).append('\n')
            // The thread that crashed has the tombstone's own number; else the first one
            var crashed: Tombstone? = null
            for (r in threads) {
                val e = Tombstone(data, r[0], r[1]); var key = -1L; var v: Tombstone? = null
                while (e.next()) { if (e.field == 1 && e.kind == 0) key = e.num else if (e.field == 2 && e.kind == 2) v = e.sub() }
                if (v != null && (key == tid || crashed == null)) crashed = v
                if (key == tid) break
            }
            crashed?.let { c ->
                var name = ""; var n = 0; val frames = StringBuilder()
                while (c.next()) {
                    if (c.field == 2 && c.kind == 2) name = c.str()
                    else if (c.field == 4 && c.kind == 2 && n < 16) {
                        val f = c.sub(); var fn = ""; var lib = ""; var pc = 0L; var off = 0L
                        while (f.next()) {
                            if (f.field == 1 && f.kind == 0) pc = f.num
                            else if (f.field == 4 && f.kind == 2) fn = f.str()
                            else if (f.field == 5 && f.kind == 0) off = f.num
                            else if (f.field == 6 && f.kind == 2) lib = f.str()
                        }
                        frames.append(String.format(Locale.ROOT, "#%02d %s", n++, lib.substringAfterLast('/').ifEmpty { "?" }))
                            .append(if (fn.isEmpty()) " pc 0x" + java.lang.Long.toHexString(pc) else " (" + fn.take(120) + "+" + off + ")").append('\n')
                    }
                }
                o.append("thread ").append(name.ifEmpty { "?" }).append('\n').append(frames)
            }
            return o.toString().take(4000)
        }
    }
}
