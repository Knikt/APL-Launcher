package com.knikt.apllauncher

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.os.Messenger
import android.provider.Settings
import android.util.Log

/* The launcher's end of the Home button. HomeKeyService.kt lives in a small process of its own: Android gives it half a
   second to answer for a key, and hands the key to the device's launcher after that; a launcher that is drawing its
   pages takes longer on a slow box. That service binds this one, which does two things:
   - messages between the two, each way (what Home does, sleep, off);
   - the launcher's process stays there while the service is on, for the Sleep Timer and the alerts over apps.
   Not exported: only this package can bind it. */
class HomeLink : Service() {
    companion object {
        const val HELLO = 1                        // the service is on: replyTo is its end
        const val HELD = 2                         // Home held: the Control Center
        const val HIDE = 3                         // Home pressed: no page over the apps any more
        const val STATE = 11                       // arg1: agreed. arg2: Home opens APL Launcher (or the device's own)
        const val SLEEP = 12
        const val SYSTEM_HOME = 13
        const val OFF = 14
        @Volatile private var service: Messenger? = null

        fun send(what: Int, a: Int = 0, b: Int = 0): Boolean = try {
            service?.let { it.send(Message.obtain(null, what, a, b)); true } ?: false
        } catch (e: Exception) { Log.w(Web.TAG, "home button: $e"); false }

        private fun tell(ctx: Context) = send(STATE, if (Variant.agreed(ctx)) 1 else 0, if (Bridge.prefs(ctx).getString("catchHome", "1") != "0") 1 else 0)
    }

    private val inbox = Messenger(Handler(Looper.getMainLooper()) { m ->
        when (m.what) {
            HELLO -> { service = m.replyTo; hello() }
            HELD -> controlCenter()
            HIDE -> Overlay.hide()
        }
        true
    })
    private val watch = SharedPreferences.OnSharedPreferenceChangeListener { _, key -> if (key == Variant.AGREED || key == "catchHome") tell(this) }

    override fun onCreate() { super.onCreate(); Bridge.prefs(this).registerOnSharedPreferenceChangeListener(watch) }
    override fun onBind(i: Intent) = inbox.binder
    override fun onUnbind(i: Intent): Boolean {
        service = null
        MainActivity.event("accessibility", "false")
        return false
    }
    override fun onDestroy() { Bridge.prefs(this).unregisterOnSharedPreferenceChangeListener(watch); super.onDestroy() }

    private fun hello() {
        Log.i(Web.TAG, "home button: service on, agreed: ${Variant.agreed(this)}")
        tell(this)
        MainActivity.event("accessibility", "true")
        // The process starts again with the service: the two alarms that need it are asked again (Variant.kt)
        SleepReceiver.at(this).let { if (it > 0) SleepReceiver.arm(applicationContext, it) }
        ScreenTime.again(this)
    }

    private fun controlCenter() {
        if (MainActivity.resumed) { MainActivity.pressKey(403); return }          // the launcher's own Control Center
        if (Settings.canDrawOverlays(this)) { Overlay.toggle(applicationContext); return }
        try {
            startActivity(Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT).putExtra(MainActivity.EXTRA_ACTION, "controlcenter"))
        } catch (e: Exception) { Log.w(Web.TAG, "home button: $e") }
    }
}
