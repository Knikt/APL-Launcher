package com.knikt.apllauncher

import android.accessibilityservice.AccessibilityService
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import android.view.KeyEvent
import android.view.accessibility.AccessibilityEvent

/* The remote's Home button, on the devices that keep it for their own launcher whatever the Home app is (Android TV 12
   and later, Google TV). Two things turn it on, both by hand: "Agree" on the launcher's page that says what it does
   (android/web/store.js), then Android's Accessibility settings.
   - Home pressed: APL Launcher. Home held: its Control Center, over the app in front when that was allowed.
   - Sleep and the Sleep Timer: Android's own "lock screen", which a TV takes as sleep.
   Android hands an accessibility service every button of the remote. This one looks at Home and lets every other
   button go on, untouched and unread. It asks for no event of the screen (home_key_service.xml has no
   accessibilityEventTypes, canRetrieveWindowContent is false), keeps nothing and sends nothing. */
class HomeKeyService : AccessibilityService() {
    companion object {
        @Volatile var instance: HomeKeyService? = null
        private const val LONG_MS = 600L
    }

    private val h = Handler(Looper.getMainLooper())
    private var held = false
    private var taken = false                      // Home went down here: its release is taken too, and only then
    private var ownHomeUntil = 0L
    private val longHome = Runnable { held = true; controlCenter() }

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
        Log.i(Web.TAG, "home button: service on, agreed: ${Variant.agreed(this)}")
        MainActivity.event("accessibility", "true")
        // The process starts again with the service: the two alarms that need it are asked again (Variant.kt)
        SleepReceiver.at(this).let { if (it > 0) SleepReceiver.arm(applicationContext, it) }
        ScreenTime.again(this)
    }
    override fun onDestroy() {
        instance = null
        h.removeCallbacksAndMessages(null)
        MainActivity.event("accessibility", "false")
        super.onDestroy()
    }
    override fun onAccessibilityEvent(e: AccessibilityEvent) {}
    override fun onInterrupt() {}

    override fun onKeyEvent(e: KeyEvent): Boolean {
        if (e.keyCode != KeyEvent.KEYCODE_HOME) return false
        if (e.action == KeyEvent.ACTION_UP) {
            if (!taken) return false
            taken = false
            h.removeCallbacks(longHome)
            if (!held && !e.isCanceled) shortHome()
            return true
        }
        if (e.action != KeyEvent.ACTION_DOWN) return false
        if (e.repeatCount > 0) {
            // Android marks the held key itself: no need to wait for the timer
            if (taken && !held && (e.flags and KeyEvent.FLAG_LONG_PRESS) != 0) { h.removeCallbacks(longHome); longHome.run() }
            return taken
        }
        // Not agreed to, or Android's own Home sent just below: the button does what it does without this service
        if (!Variant.agreed(this) || SystemClock.uptimeMillis() < ownHomeUntil) return false
        taken = true
        held = false
        h.removeCallbacks(longHome)
        h.postDelayed(longHome, LONG_MS)
        return true
    }

    private fun shortHome() {
        if (Overlay.isShown()) Overlay.hide()
        // Settings, Home Button: APL Launcher, or the device's own
        if (Bridge.prefs(this).getString("catchHome", "1") != "0" || AppList.isDefaultHome(this)) open(true, null) else androidHome()
    }

    private fun controlCenter() {
        if (MainActivity.resumed) { MainActivity.pressKey(403); return }          // the launcher's own Control Center
        if (Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(this)) Overlay.toggle(applicationContext)
        else open(false, "controlcenter")
    }

    private fun open(home: Boolean, action: String?) {
        val i = Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)
        if (home) i.putExtra(MainActivity.EXTRA_HOME, true)
        if (action != null) i.putExtra(MainActivity.EXTRA_ACTION, action)
        try { startActivity(i) } catch (e: Exception) { Log.w(Web.TAG, "home button: $e") }
    }

    /* The device's own Home. The key Android makes for it comes through here too: let through */
    fun androidHome() {
        ownHomeUntil = SystemClock.uptimeMillis() + 700
        performGlobalAction(GLOBAL_ACTION_HOME)
    }
    fun turnOff() { if (Build.VERSION.SDK_INT >= 28) performGlobalAction(GLOBAL_ACTION_LOCK_SCREEN) }
}
