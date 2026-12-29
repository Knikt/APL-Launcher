package com.knikt.apllauncher

import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Settings

/* The remote's Home button in a store's package: the service is in the launcher itself (HomeKeyService.kt), where the
   package of GitHub needs a second app (src/github). The rest of the launcher asks both the same way.
   The service sees the Home button only, so nothing here knows which app is in front: the App Switcher lists the apps
   the launcher opened. */
object HomeButton {
    /* The second app of the GitHub package, when somebody has both: not on the Home Screen */
    const val PKG = "com.knikt.apllauncher.home"

    val front get() = ""
    private val opened = ArrayList<String>()
    fun recent(): List<String> = synchronized(opened) { ArrayList(opened) }

    /* An app the launcher opened: the App Switcher's list, and The Last App of At Power-On */
    fun opened(ctx: Context, i: Intent) {
        val pkg = i.component?.packageName ?: return
        if (pkg == ctx.packageName || i.hasCategory(Intent.CATEGORY_HOME) || pkg.contains("settings")) return
        synchronized(opened) {
            opened.remove(pkg); opened.add(0, pkg)
            while (opened.size > 12) opened.removeAt(opened.size - 1)
        }
        val p = Bridge.prefs(ctx)
        if (p.getString("startApp", "") == "last") p.edit().putString("lastApp", pkg).apply()
    }

    fun forget(pkg: String): Boolean = synchronized(opened) { opened.remove(pkg) }

    fun installed(@Suppress("UNUSED_PARAMETER") ctx: Context) = true
    fun knowsButtons(@Suppress("UNUSED_PARAMETER") ctx: Context) = false
    fun oldServiceWasOn(@Suppress("UNUSED_PARAMETER") ctx: Context) = false

    /* Turned on in Android's Accessibility settings */
    fun listed(ctx: Context): Boolean {
        val list = Settings.Secure.getString(ctx.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: ""
        return list.split(':').any { it.startsWith(ctx.packageName + "/") }
    }
    /* On, and agreed to on the launcher's own page: one without the other does nothing */
    fun isOn(ctx: Context) = Variant.agreed(ctx) && listed(ctx)

    fun send(ctx: Context, command: String): Boolean {
        val s = HomeKeyService.instance
        if (s == null || !isOn(ctx)) return false
        when (command) {
            "sleep" -> Web.onMain { s.turnOff() }
            "global:home" -> Web.onMain { s.androidHome() }
            else -> return false
        }
        return true
    }

    /* Asleep now: "lock screen" (Android 9+), which a TV takes as sleep */
    fun sleep(ctx: Context): Boolean {
        if (Build.VERSION.SDK_INT < 28 || !isOn(ctx)) return false
        Web.onMain { Overlay.hide() }
        return send(ctx, "sleep")
    }
}
