package com.knikt.apllauncher

import android.app.AlarmManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log

/* The Sleep Timer: Android counts, so it works whatever app is in front. At the time chosen, the device
   goes to sleep through APL Launcher Home Button ("lock screen", which a TV takes as sleep). */
class SleepReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        val at = Bridge.prefs(c).getLong("sleepAt", 0L)
        if (at == 0L || System.currentTimeMillis() < at - 60 * 1000L) return
        val set = Bridge.prefs(c).getLong("sleepSet", 0L)
        Bridge.prefs(c).edit().remove("sleepAt").apply()
        // (2.0) one timer with APL TV (AplTv.kt): the last choice counts, asked away from the main thread
        val done = goAsync()
        Thread {
            try {
                val later = AplTv.newerSleep(c, set, at)
                if (later != null) { if (later > System.currentTimeMillis()) schedule(c, later) }
                else if (!HomeButton.sleep(c)) Log.w(Web.TAG, "sleep timer: APL Launcher Home Button is not on")
            } finally { done.finish() }
        }.start()
    }

    companion object {
        fun at(c: Context): Long {
            val at = Bridge.prefs(c).getLong("sleepAt", 0L)
            return if (at > System.currentTimeMillis()) at else 0L
        }

        fun schedule(c: Context, at: Long) {
            val app = c.applicationContext
            if (at > 0) Bridge.prefs(app).edit().putLong("sleepAt", at).putLong("sleepSet", System.currentTimeMillis()).apply() else Bridge.prefs(app).edit().remove("sleepAt").apply()
            arm(app, at)
        }

        /* Android asked to wake the launcher then (Variant.kt); 0: not any more */
        fun arm(app: Context, at: Long) = Variant.wake(app, AlarmManager.RTC_WAKEUP, at, 1, SleepReceiver::class.java)
    }
}
