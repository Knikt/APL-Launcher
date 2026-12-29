package com.knikt.apllauncher

import android.app.ActivityManager
import android.app.AlarmManager
import android.app.AppOpsManager
import android.app.PendingIntent
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Process

/* What the package of GitHub does its own way. The one of a store (src/store, tools/make-android.py --store play) has
   a file of the same name, with what that store allows. */
object Variant {
    const val STORE = false

    /* APL TV on this device: the package of GitHub too */
    @Suppress("UNUSED_PARAMETER") fun aplTv(ctx: Context) = "com.knikt.apltv"

    @Suppress("UNUSED_PARAMETER") fun ask(ctx: Context, what: String) = false

    /* ---------- the apps used lately, from Android's usage statistics when that access was given (adb, docs/android.md) ---------- */
    fun usageAccess(ctx: Context): Boolean {
        return try {
            val ops = ctx.getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
            @Suppress("DEPRECATION")
            val mode = ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), ctx.packageName)
            mode == AppOpsManager.MODE_ALLOWED
        } catch (e: Exception) { false }
    }
    fun usedLately(ctx: Context): List<String> {
        if (!usageAccess(ctx)) return emptyList()
        return try {
            val um = ctx.getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
            val now = System.currentTimeMillis()
            um.queryUsageStats(UsageStatsManager.INTERVAL_DAILY, now - 4 * 3600 * 1000L, now)
                .filter { it.lastTimeUsed > now - 4 * 3600 * 1000L && it.packageName != ctx.packageName }
                .sortedByDescending { it.lastTimeUsed }
                .map { it.packageName }
        } catch (e: Exception) { emptyList() }
    }

    /* (2.1) My Subscriptions: each app that was in front for a minute or more in the last eight days, and the day */
    fun usedDays(ctx: Context): List<Pair<String, String>> {
        if (!usageAccess(ctx)) return emptyList()
        return try {
            val um = ctx.getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
            val now = System.currentTimeMillis()
            val day = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US)
            um.queryUsageStats(UsageStatsManager.INTERVAL_DAILY, now - 8 * 24 * 3600 * 1000L, now)
                .filter { it.totalTimeInForeground >= 60_000L && it.lastTimeUsed > 0L && it.packageName != ctx.packageName }
                .map { it.packageName to day.format(java.util.Date(it.lastTimeUsed)) }
                .distinct().take(200)
        } catch (e: Exception) { emptyList() }
    }

    /* ---------- an app in the background closed ---------- */
    // Android 14: killBackgroundProcesses only for the app's own processes
    val canClose get() = Build.VERSION.SDK_INT < 34
    fun close(am: ActivityManager, pkg: String): Boolean = try { am.killBackgroundProcesses(pkg); true } catch (e: Exception) { false }

    /* ---------- woken at a time (the Sleep Timer, a child's screen time): USE_EXACT_ALARM ---------- */
    @Suppress("UNUSED_PARAMETER") fun onTime(ctx: Context) = true
    fun wake(app: Context, type: Int, at: Long, code: Int, receiver: Class<*>) {
        val am = app.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 23) PendingIntent.FLAG_IMMUTABLE else 0)
        val pi = PendingIntent.getBroadcast(app, code, Intent(app, receiver), flags)
        am.cancel(pi)
        if (at <= 0) return
        try {
            when {
                Build.VERSION.SDK_INT >= 31 && !am.canScheduleExactAlarms() -> am.setAndAllowWhileIdle(type, at, pi)
                Build.VERSION.SDK_INT >= 23 -> am.setExactAndAllowWhileIdle(type, at, pi)
                else -> am.setExact(type, at, pi)
            }
        } catch (e: SecurityException) { am.set(type, at, pi) }
    }
}
