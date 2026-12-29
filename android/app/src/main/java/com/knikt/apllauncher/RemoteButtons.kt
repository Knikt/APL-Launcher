package com.knikt.apllauncher

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/* (2.0) The launcher's side of the remote's buttons: the choices kept for APL Launcher Home Button, which has the
   keys (android/homebutton, KeyService.kt), what it asks for at a press (the sleep timer, a scene of Home Assistant),
   and the last app used, for At Power-On. */
object RemoteButtons {
    /* The module on this device knows the buttons (its manifest says so): one from before 2.0 doesn't */
    fun known(ctx: Context): Boolean = try {
        (ctx.packageManager.getApplicationInfo(HomeButton.PKG, PackageManager.GET_META_DATA).metaData?.getInt("com.knikt.apllauncher.buttons", 0) ?: 0) > 0
    } catch (e: Exception) { false }

    /* From the page (android.js). home: Home Assistant's address and token, "" as soon as no button needs them; texts:
       what a press can say, in the launcher's language. */
    fun save(ctx: Context, buttons: String, home: String, texts: String) {
        if (buttons.length > 20_000 || home.length > 8_000 || texts.length > 2_000) return
        val p = Bridge.prefs(ctx)
        if (p.getString("buttons", "") != buttons || p.getString("buttonsHome", "") != home || p.getString("buttonTexts", "") != texts) {
            val e = p.edit().putString("buttons", buttons).putString("buttonTexts", texts)
            if (home.isEmpty()) e.remove("buttonsHome") else e.putString("buttonsHome", home)
            e.apply()
        }
        HomeButton.send(ctx, "buttons:$buttons")
    }
    fun text(ctx: Context, key: String): String = try { JSONObject(Bridge.prefs(ctx).getString("buttonTexts", "") ?: "").optString(key) } catch (e: Exception) { "" }

    /* The sleep timer, one step further at each press: 15, 30, 60, 90, 120 minutes, off. Returns what to say. */
    fun nextTimer(ctx: Context): String {
        val now = System.currentTimeMillis(); val at = SleepReceiver.at(ctx)
        val next = nextStep(if (at > now) (at - now) / 60_000.0 else 0.0)
        SleepReceiver.schedule(ctx, if (next > 0) now + next * 60_000L else 0L)
        return if (next > 0) text(ctx, "timer").replace("{n}", next.toString()) else text(ctx, "timerOff")
    }
    fun nextStep(minutesLeft: Double): Int = intArrayOf(15, 30, 60, 90, 120).firstOrNull { it > minutesLeft + 1 } ?: 0

    /* A scene or a script started, a device turned on or off, by Home Assistant's own REST API. What happened comes back
       to the module as a line of text, without the address or the token. */
    fun home(ctx: Context, entity: String) {
        val app = ctx.applicationContext
        val access = try { JSONObject(Bridge.prefs(app).getString("buttonsHome", "") ?: "") } catch (e: Exception) { JSONObject() }
        val base = access.optString("url").trimEnd('/'); val token = access.optString("token")
        if (!Regex("^https?://[^\\s/]+$").matches(base) || token.isEmpty() || !Regex("^[a-z_]+\\.[a-z0-9_]+$").matches(entity)) {
            HomeButton.send(app, "note:" + text(app, "homeOff"))
            return
        }
        val name = access.optJSONObject("names")?.optString(entity).orEmpty().ifEmpty { entity }
        val domain = entity.substringBefore('.')
        val service = if (domain == "scene" || domain == "script") "$domain/turn_on" else "homeassistant/toggle"
        Thread {
            var ok = false
            var c: HttpURLConnection? = null
            try {
                c = URL("$base/api/services/$service").openConnection() as HttpURLConnection
                c.connectTimeout = 5000; c.readTimeout = 6000; c.requestMethod = "POST"; c.doOutput = true
                c.instanceFollowRedirects = false                    // the token goes to this address only
                c.setRequestProperty("Authorization", "Bearer $token")
                c.setRequestProperty("Content-Type", "application/json")
                c.outputStream.use { it.write(JSONObject().put("entity_id", entity).toString().toByteArray()) }
                ok = c.responseCode in 200..299
                if (!ok) Log.w(Web.TAG, "Home Assistant: answer ${c.responseCode}")
            } catch (e: Exception) { Log.w(Web.TAG, "Home Assistant: ${e.javaClass.simpleName}") }
            finally { try { c?.disconnect() } catch (e: Exception) {} }
            HomeButton.send(app, "note:" + if (ok) name else text(app, "homeSilent"))
        }.start()
    }

    /* ---------- At Power-On ---------- */
    private val main = Handler(Looper.getMainLooper())
    private var seen = Runnable {}
    /* The Last App: the one in front for 20 s, only while At Power-On asks for it, and not in the three minutes after a
       start, when the device opens things by itself. */
    fun front(ctx: Context, pkg: String, home: Boolean) {
        main.removeCallbacks(seen)
        if (home || pkg == ctx.packageName || pkg == HomeButton.PKG || pkg.contains("settings") || SystemClock.elapsedRealtime() < 3 * 60_000L) return
        val app = ctx.applicationContext
        val p = Bridge.prefs(app)
        if (p.getString("startApp", "") != "last" || p.getString("lastApp", "") == pkg) return
        seen = Runnable { if (HomeButton.front == pkg && AppList.launchIntent(app, pkg) != null) p.edit().putString("lastApp", pkg).apply() }
        main.postDelayed(seen, 20_000L)
    }
    /* What opens at power-on over the launcher, none for the launcher alone or for an app deleted since */
    fun powerOn(ctx: Context, value: String): List<Intent> = when {
        value == "apltv" -> listOfNotNull(AppList.launchIntent(ctx, MainActivity.APLTV))
        value == "last" -> listOfNotNull(Bridge.prefs(ctx).getString("lastApp", "").orEmpty().ifEmpty { null }?.let { AppList.launchIntent(ctx, it) })
        value.startsWith("app:") -> listOfNotNull(AppList.launchIntent(ctx, value.substring(4)))
        value.startsWith("source:") -> Inputs.intentsFor(ctx, value)
        else -> emptyList()
    }
}
