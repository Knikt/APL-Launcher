package com.knikt.apllauncher

import android.content.Context
import org.json.JSONObject

/* The API keys of the launcher's Top Shelf (TMDB, YouTube, Fanart.tv). On Samsung, APL Launcher Setup writes them into
   the package before signing it; the Android .apk is signed with APL Launcher's own key and can't be changed on the
   user's PC, so the published one has none. They are kept here instead, in the app's own storage:
   - typed on the TV, Settings › Appearance › Top Shelf › Online Services (android/web/android.js);
   - or, for the package of GitHub, sent by APL Launcher Setup over adb (src/github, KeysReceiver.kt).
   The page reads them at start (android.js); a key in the package's keys.local.js (your own build) is used when none
   is kept here. */
object Keys {
    val NAMES = listOf("tmdb", "youtube", "fanart")
    private val VALUE = Regex("^[A-Za-z0-9_-]{8,100}$")

    fun json(ctx: Context): String {
        val p = Bridge.prefs(ctx)
        val o = JSONObject()
        for (n in NAMES) p.getString("key.$n", null)?.let { if (it.isNotEmpty()) o.put(n, it) }
        return o.toString()
    }

    /* An empty value removes the key. Anything else must look like a key. */
    fun set(ctx: Context, name: String, value: String): Boolean {
        if (name !in NAMES) return false
        val v = value.trim()
        if (v.isNotEmpty() && !VALUE.matches(v)) return false
        Bridge.prefs(ctx).edit().apply { if (v.isEmpty()) remove("key.$name") else putString("key.$name", v) }.apply()
        return true
    }
}
