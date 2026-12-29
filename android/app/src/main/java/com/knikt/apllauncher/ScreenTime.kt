package com.knikt.apllauncher

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.SharedPreferences
import android.os.Build
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import android.widget.Toast
import org.json.JSONArray
import org.json.JSONObject

/* (2.0) A kids profile's screen time (launcher/js/screentime.js): the time the launcher is not in front with the
   screen on. The page gives the seconds left today and the seconds until the bedtime before an app opens (arm);
   counting starts when the launcher leaves the screen (MainActivity.onPause) and an alarm wakes it 5 minutes before the
   end (a line over the app), then at the end: the launcher comes back over the app, where Android allows it (can).
   Seconds are read on a clock that a new date doesn't move; everything is written down, so a process Android closed
   goes on from there.
   Also how long the screen was off, for Who's Watching? (whoswatching.js). */
object ScreenTime {
    private var watching = false                        // this process hears the screen go off and come on
    private fun store(c: Context): SharedPreferences = c.applicationContext.getSharedPreferences("time", Context.MODE_PRIVATE)
    private fun screenOn(c: Context) = (c.getSystemService(Context.POWER_SERVICE) as PowerManager).isInteractive

    /* Android 10 lets an app open its screen over another one only with "draw over other apps"; else Home does it, pressed
       by APL Launcher Home Button, when Home opens APL Launcher */
    private fun mayOpen(c: Context) = Build.VERSION.SDK_INT < 29 || Settings.canDrawOverlays(c)
    fun can(c: Context) = mayOpen(c) || (HomeButton.isOn(c) && AppList.isDefaultHome(c))

    fun arm(c: Context, json: String) {
        val o = JSONObject(json)
        val bed = o.optLong("bed", -1)
        store(c).edit().clear().putString("off", store(c).getString("off", "[]")).putLong("offAt", store(c).getLong("offAt", 0))
            .putString("id", o.optString("id")).putLong("left", o.optLong("left", -1)).putInt("warn", o.optInt("warn"))
            .putLong("bedAt", if (bed < 0) -1 else System.currentTimeMillis() + bed * 1000).putString("text", o.optString("text"))
            .putBoolean("away", !MainActivity.resumed).putLong("since", if (MainActivity.resumed) 0 else SystemClock.elapsedRealtime()).apply()
        if (!MainActivity.resumed) plan(c)
    }
    fun off(c: Context) { store(c).edit().remove("id").putLong("since", 0).putBoolean("away", false).apply(); alarm(c, 0) }

    /* The launcher leaves the screen, and is back */
    fun left(c: Context) {
        if (store(c).getString("id", null) == null) return
        store(c).edit().putBoolean("away", true).putLong("since", if (screenOn(c)) SystemClock.elapsedRealtime() else 0).apply()
        plan(c)
    }
    fun back(c: Context) {
        if (!store(c).getBoolean("away", false)) return
        count(c)
        store(c).edit().putBoolean("away", false).putLong("since", 0).apply()
        alarm(c, 0)
    }
    /* Seconds seen for this absence, -1 when it is not known */
    fun spent(c: Context, id: String): Double {
        count(c)
        return if (store(c).getString("id", null) == id) store(c).getLong("ms", 0) / 1000.0 else -1.0
    }

    private fun count(c: Context) {
        val s = store(c)
        val since = s.getLong("since", 0)
        if (since == 0L) return
        val now = SystemClock.elapsedRealtime()
        // now < since: the device started again meanwhile
        s.edit().putLong("ms", s.getLong("ms", 0) + maxOf(0L, now - since)).putLong("since", now).apply()
    }
    private fun rest(s: SharedPreferences): Long {
        val left = s.getLong("left", -1)
        val bed = s.getLong("bedAt", -1)
        return minOf(if (left < 0) Long.MAX_VALUE else left * 1000 - s.getLong("ms", 0), if (bed < 0) Long.MAX_VALUE else bed - System.currentTimeMillis())
    }
    private fun plan(c: Context) {
        val s = store(c)
        val rest = rest(s)
        if (s.getLong("since", 0) == 0L || rest == Long.MAX_VALUE) { alarm(c, 0); return }
        val warn = s.getInt("warn", 0) * 1000L
        alarm(c, maxOf(1000L, if (rest > warn && !s.getBoolean("warned", false)) rest - warn else rest))
    }
    private fun alarm(c: Context, ms: Long) {
        val app = c.applicationContext
        val am = app.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 23) PendingIntent.FLAG_IMMUTABLE else 0)
        val pi = PendingIntent.getBroadcast(app, 2, Intent(app, ScreenTimeReceiver::class.java), flags)
        am.cancel(pi)
        if (ms <= 0) return
        val at = SystemClock.elapsedRealtime() + ms
        try {
            when {
                Build.VERSION.SDK_INT >= 31 && !am.canScheduleExactAlarms() -> am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, pi)
                Build.VERSION.SDK_INT >= 23 -> am.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, pi)
                else -> am.setExact(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, pi)
            }
        } catch (e: SecurityException) { am.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, pi) }
    }

    fun ring(c: Context) {
        val s = store(c)
        if (s.getString("id", null) == null || !s.getBoolean("away", false) || MainActivity.resumed) return
        val on = screenOn(c)
        // Started for this alarm alone, with the screen off: nobody knows since when
        if (!on && !watching) s.edit().putLong("since", 0).apply()
        count(c)
        watch(c)
        if (!on) { s.edit().putLong("since", 0).apply(); return }
        val rest = rest(s)
        if (rest <= 1000) {
            Log.i(Web.TAG, "screen time over: launcher")
            open(c)
            alarm(c, 20_000)                            // again, if an app is opened by a button of the remote
            return
        }
        if (!s.getBoolean("warned", false) && rest <= s.getInt("warn", 0) * 1000L + 1500) {
            s.edit().putBoolean("warned", true).apply()
            // Opened with less than that left, the line would come at once: the launcher knows
            if (rest > s.getInt("warn", 0) * 1000L - 5000) s.getString("text", "").let { if (!it.isNullOrEmpty()) Toast.makeText(c.applicationContext, it, Toast.LENGTH_LONG).show() }
        }
        plan(c)
    }
    private fun open(c: Context) {
        try {
            if (mayOpen(c)) c.startActivity(Intent(c, MainActivity::class.java).putExtra(MainActivity.EXTRA_ACTION, "timeup").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            else HomeButton.send(c, "global:home")
        } catch (e: Exception) { Log.w(Web.TAG, "screen time: $e") }
    }

    /* ---------- the screen off, then on ---------- */
    fun watch(c: Context) {
        if (watching) return
        watching = true
        val app = c.applicationContext
        if (screenOn(app)) woke(app)                    // closed by Android while the screen was off
        val r = object : BroadcastReceiver() {
            override fun onReceive(x: Context, i: Intent) { if (i.action == Intent.ACTION_SCREEN_OFF) slept(app) else woke(app) }
        }
        app.registerReceiver(r, IntentFilter().apply { addAction(Intent.ACTION_SCREEN_OFF); addAction(Intent.ACTION_SCREEN_ON) })
    }
    private fun slept(c: Context) {
        count(c)
        store(c).edit().putLong("offAt", System.currentTimeMillis()).putLong("since", 0).apply()
        alarm(c, 0)
    }
    private fun woke(c: Context) {
        val s = store(c)
        val off = s.getLong("offAt", 0)
        if (off > 0) {
            val all = try { JSONArray(s.getString("off", "[]")) } catch (e: Exception) { JSONArray() }
            all.put(JSONArray().put(off).put(System.currentTimeMillis()))
            while (all.length() > 8) all.remove(0)
            s.edit().putString("off", all.toString()).putLong("offAt", 0).apply()
        }
        if (s.getBoolean("away", false) && s.getLong("since", 0) == 0L && s.getString("id", null) != null) {
            s.edit().putLong("since", SystemClock.elapsedRealtime()).apply()
            plan(c)
        }
    }
    /* Milliseconds the screen was off since that date; a device that started meanwhile was off too */
    fun sleptMs(c: Context, since: Long): Double {
        val boot = System.currentTimeMillis() - SystemClock.elapsedRealtime()
        var ms = maxOf(0L, boot - since)
        val all = try { JSONArray(store(c).getString("off", "[]")) } catch (e: Exception) { JSONArray() }
        for (i in 0 until all.length()) {
            val a = all.optJSONArray(i) ?: continue
            ms += maxOf(0L, a.optLong(1) - maxOf(a.optLong(0), since, boot))
        }
        return ms.toDouble()
    }
}

class ScreenTimeReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) { ScreenTime.ring(c) }
}
