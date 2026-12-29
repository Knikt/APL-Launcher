package com.knikt.apllauncher

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.SharedPreferences
import android.database.ContentObserver
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.util.Log
import android.widget.Toast
import org.json.JSONObject

/* (2.1) Quiet Hours (launcher/js/quiethours.js): between two hours the volume stays under a limit, whatever is in front.
   The page gives the hours, the limit and the sentences; the rules are in QuietRules.kt. The volume is followed only
   while Quiet Hours is on, by what Android says of its own settings (a ContentObserver) and of the sound, and an alarm wakes this part at
   the start of the quiet hours when Android has closed the app meanwhile. The word goes to the launcher's page when it is
   in front, else over the app (Island.kt), else it is a plain toast. Nothing runs with the screen off. */
object QuietHours {
    private val h = Handler(Looper.getMainLooper())
    private var app: Context? = null
    private var conf: QuietRules.Conf? = null
    private var st = QuietRules.State()
    private var words = JSONObject()
    private var hears = false
    private var glide: Glide? = null
    private var dead = 0L                                  // the start of the quiet hours whose sound could not be lowered
    private class Glide(val from: Int, val to: Int) { var last = from; var step: Runnable? = null }

    private fun store(c: Context): SharedPreferences = c.applicationContext.getSharedPreferences("quiet", Context.MODE_PRIVATE)
    private fun audio(c: Context) = c.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private fun screenOn(c: Context) = (c.getSystemService(Context.POWER_SERVICE) as PowerManager).isInteractive

    /* The app starts, or its alarm rings: what the page said last */
    fun start(c: Context) {
        val a = c.applicationContext
        Web.onMain {
            if (app != null) { look(); return@onMain }
            app = a
            read(store(a).getString("conf", null))
            val s = store(a)
            st = QuietRules.State(s.getLong("win", 0), s.getLong("allowed", 0), s.getLong("at", 0))
            follow()
        }
    }
    /* { conf: { from, until, max, shift, words } or null, state: { win, allowed, at } } */
    fun configure(c: Context, json: String) {
        val o = JSONObject(json)
        val a = c.applicationContext
        Web.onMain {
            app = a
            val said = o.optJSONObject("conf")
            store(a).edit().putString("conf", said?.toString()).apply()
            read(said?.toString())
            val s = o.optJSONObject("state")
            if (s != null && s.optLong("at") >= st.at) { st = QuietRules.State(s.optLong("win"), s.optLong("allowed"), s.optLong("at")); keep() }
            dead = 0
            follow()
        }
    }
    fun state(c: Context): String {
        val s = store(c)
        return JSONObject().put("win", s.getLong("win", 0)).put("allowed", s.getLong("allowed", 0)).put("at", s.getLong("at", 0)).toString()
    }

    private fun read(json: String?) {
        conf = null
        val o = try { JSONObject(json ?: return) } catch (e: Exception) { return }
        val from = o.optInt("from", -1)
        val until = o.optInt("until", -1)
        val max = o.optInt("max", -1)
        val shift = o.optInt("shift", 0)
        if (from !in 0..1439 || until !in 0..1439 || max !in 0..100 || shift !in -840..840) return
        words = o.optJSONObject("words") ?: JSONObject()
        conf = QuietRules.Conf(from, until, max, shift)
    }
    private fun keep() { app?.let { store(it).edit().putLong("win", st.win).putLong("allowed", st.allowed).putLong("at", st.at).apply() } }

    private val again = Runnable { look() }
    private val observer = object : ContentObserver(h) { override fun onChange(self: Boolean) { heard() } }
    private val receiver = object : BroadcastReceiver() { override fun onReceive(c: Context, i: Intent) { look() } }
    /* Android tells an app that is not in front of its settings 10 s late (measured on Android 14): the sound's own word comes at once */
    private val loud = object : BroadcastReceiver() { override fun onReceive(c: Context, i: Intent) { heard() } }
    private fun follow() {
        val a = app ?: return
        stopGlide()
        h.removeCallbacks(again)
        val on = conf != null
        if (on != hears) {
            hears = on
            try {
                if (on) {
                    // Android writes each volume in its settings, one per output (volume_music_hdmi…)
                    a.contentResolver.registerContentObserver(Settings.System.CONTENT_URI, true, observer)
                    a.registerReceiver(receiver, IntentFilter().apply { addAction(Intent.ACTION_SCREEN_ON); addAction(Intent.ACTION_TIME_CHANGED); addAction(Intent.ACTION_TIMEZONE_CHANGED) })
                    a.registerReceiver(loud, IntentFilter("android.media.VOLUME_CHANGED_ACTION"))
                } else { a.contentResolver.unregisterContentObserver(observer); a.unregisterReceiver(receiver); a.unregisterReceiver(loud) }
            } catch (e: Exception) { Log.w(Web.TAG, "quiet hours: $e") }
        }
        if (on) look() else alarm(a, 0)
    }

    private fun volume(): Int { val a = app ?: return -1; return try { audio(a).getStreamVolume(AudioManager.STREAM_MUSIC) } catch (e: Exception) { -1 } }
    private fun muted(): Boolean { val a = app ?: return true; return Build.VERSION.SDK_INT >= 23 && audio(a).isStreamMute(AudioManager.STREAM_MUSIC) }
    /* The limit in this device's own steps (often 15 for the whole volume): never more than what was chosen, never silence */
    private fun limit(a: Context, max: Int): Int { val all = maxOf(1, audio(a).getStreamMaxVolume(AudioManager.STREAM_MUSIC)); return if (max == 0) 0 else maxOf(1, max * all / 100) }

    /* The volume may have changed: a glide goes on unless somebody turned it up meanwhile */
    private fun heard() {
        val g = glide
        if (g != null) { if (volume() <= g.last) return; stopGlide() }
        look()
    }
    private fun look() {
        val a = app ?: return
        val c = conf ?: return
        h.removeCallbacks(again)
        if (glide != null || !screenOn(a)) return                     // the screen comes on: asked again
        val t = System.currentTimeMillis()
        val w = if (QuietRules.known(t)) QuietRules.span(c, t) else null
        if (QuietRules.known(t)) alarm(a, QuietRules.next(c, t))
        if (dead != 0L && w != null && w[0] == dead) { h.postDelayed(again, minOf(QuietRules.LOOK, w[1] - t + 50)); return }
        dead = 0
        val vol = if (audio(a).isVolumeFixed) -1 else volume()
        val r = QuietRules.step(QuietRules.Conf(c.from, c.until, limit(a, c.max), c.shift), st, t, vol, muted())
        if (r.keep) keep()
        if (r.to >= 0 && w != null) { down(a, vol, r.to, w); st.said = t }
        if (r.say.isNotEmpty()) say(r.say, w?.get(1) ?: 0L)
        // Between the two hours, looked at every half minute too: an output whose volume Android does not write down
        if (glide == null) h.postDelayed(again, maxOf(50L, minOf(r.wait + 20, if (w != null) 30000L else QuietRules.LOOK)))
    }
    /* Softly: one of the device's steps after the other, in about a second */
    private fun down(a: Context, from: Int, to: Int, w: LongArray) {
        val g = Glide(from, to)
        val n = minOf(10, from - to)
        var i = 0
        glide = g
        val one = object : Runnable {
            override fun run() {
                if (glide !== g) return
                if (volume() > g.last) { glide = null; look(); return }                // turned up meanwhile: it stops there
                if (++i > n) {
                    glide = null
                    if (volume() >= from) { dead = w[0]; say("fixed", w[1]) }          // a sound system Android has no hold on
                    look()
                    return
                }
                g.last = Math.round(from - (from - to) * i / n.toFloat())
                try { audio(a).setStreamVolume(AudioManager.STREAM_MUSIC, g.last, 0) } catch (e: Exception) { Log.w(Web.TAG, "quiet hours: $e") }
                h.postDelayed(this, if (i == n) 700 else 130)
            }
        }
        g.step = one
        one.run()
    }
    private fun stopGlide() { glide?.step?.let { h.removeCallbacks(it) }; glide = null }

    private fun say(what: String, end: Long) {
        val a = app ?: return
        if (MainActivity.resumed) {
            MainActivity.event("quiet", JSONObject().put("what", what).put("end", end).put("state", JSONObject(state(a))).toString())
            return
        }
        val line = words.optString(what)
        if (line.isEmpty()) return                                    // Do Not Disturb, or nothing to say there
        val card = JSONObject().put("level", 2).put("key", "quiet").put("ms", 8000).put("color", "#5e5ce6").put("icon", "moon").put("title", words.optString("title")).put("text", line)
        if (!Island.alert(card.toString())) Toast.makeText(a, words.optString("title") + "\n" + line, Toast.LENGTH_LONG).show()
    }

    /* The start of the next quiet hours, if the app is closed by then. Not a wake-up: a screen that is off stays off. */
    private fun alarm(a: Context, at: Long) {
        val am = a.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 23) PendingIntent.FLAG_IMMUTABLE else 0)
        val pi = PendingIntent.getBroadcast(a, 3, Intent(a, QuietHoursReceiver::class.java), flags)
        am.cancel(pi)
        if (at <= 0) return
        try {
            if (Build.VERSION.SDK_INT >= 31 && !am.canScheduleExactAlarms()) am.set(AlarmManager.RTC, at + 500, pi) else am.setExact(AlarmManager.RTC, at + 500, pi)
        } catch (e: SecurityException) { am.set(AlarmManager.RTC, at + 500, pi) }
    }
}

class QuietHoursReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) { QuietHours.start(c) }
}
