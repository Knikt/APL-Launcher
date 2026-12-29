package com.knikt.apllauncher

import android.app.ActivityManager
import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.util.Log

/* What a store's package does its own way (tools/make-android.py --store play; src/github has the other one).
   Google Play: no exact-alarm permission outside clocks and calendars, no usage statistics, no other app closed. */
object Variant {
    const val STORE = true
    const val AGREED = "homeAgreed"

    /* APL TV on this device: a store's, or the package of GitHub when that is the one installed */
    fun aplTv(ctx: Context): String {
        val here = "com.aplsuite.apltv"
        return if (!AppList.isInstalled(ctx, here) && AppList.isInstalled(ctx, "com.knikt.apltv")) "com.knikt.apltv" else here
    }

    /* The Home button (HomeKeyService.kt) does nothing before "agree", said on the launcher's own page. "off" takes
       it back and turns the service off. "service": Android has it on, whatever was said.
       "forget:<app>": off the App Switcher's list. */
    fun agreed(ctx: Context) = Bridge.prefs(ctx).getString(AGREED, "") == "1"
    fun ask(ctx: Context, what: String): Boolean = when (what) {
        "agree" -> { Bridge.prefs(ctx).edit().putString(AGREED, "1").apply(); true }
        "off" -> { Bridge.prefs(ctx).edit().remove(AGREED).apply(); HomeLink.send(HomeLink.OFF) }
        "service" -> HomeButton.listed(ctx)
        else -> what.startsWith("forget:") && HomeButton.forget(what.substring(7))
    }

    fun usageAccess(@Suppress("UNUSED_PARAMETER") ctx: Context) = false
    fun usedLately(@Suppress("UNUSED_PARAMETER") ctx: Context) = emptyList<String>()
    fun usedDays(@Suppress("UNUSED_PARAMETER") ctx: Context) = emptyList<Pair<String, String>>()

    val canClose get() = false
    fun close(@Suppress("UNUSED_PARAMETER") am: ActivityManager, @Suppress("UNUSED_PARAMETER") pkg: String) = false

    /* ---------- woken at a time (the Sleep Timer, a child's screen time) ----------
       An exact alarm that Android hands to a listener of this process needs no permission. The process stays there while
       the Home button's service is on (it holds it: HomeLink.kt), or while APL Launcher is the Home app: onTime. The plain alarm
       next to it is for the rest, a process closed all the same: Android gives it when it suits, up to an hour later. */
    fun onTime(ctx: Context) = HomeButton.isOn(ctx) || AppList.isDefaultHome(ctx)
    private val main = Handler(Looper.getMainLooper())
    private val waiting = HashMap<Int, AlarmManager.OnAlarmListener>()

    @Synchronized
    fun wake(app: Context, type: Int, at: Long, code: Int, receiver: Class<*>) {
        val am = app.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val pi = PendingIntent.getBroadcast(app, code, Intent(app, receiver), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        am.cancel(pi)
        waiting.remove(code)?.let { am.cancel(it) }
        if (at <= 0) return
        val l = AlarmManager.OnAlarmListener { rang(app, code, receiver, pi) }
        waiting[code] = l
        try { am.setExact(type, at, "apl$code", l, main) } catch (e: Exception) { Log.w(Web.TAG, "alarm: $e") }
        am.setAndAllowWhileIdle(type, at, pi)
    }
    @Synchronized
    private fun rang(app: Context, code: Int, receiver: Class<*>, pi: PendingIntent) {
        waiting.remove(code)
        (app.getSystemService(Context.ALARM_SERVICE) as AlarmManager).cancel(pi)
        app.sendBroadcast(Intent(app, receiver))
    }
}
