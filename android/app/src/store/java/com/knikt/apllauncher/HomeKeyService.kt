package com.knikt.apllauncher

import android.accessibilityservice.AccessibilityService
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.Message
import android.os.Messenger
import android.os.SystemClock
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
   accessibilityEventTypes, canRetrieveWindowContent is false), keeps nothing and sends nothing.
   In a process of its own, with nothing in it but these keys: HomeLink.kt says why, and does the rest. */
class HomeKeyService : AccessibilityService() {
    private companion object { const val LONG_MS = 600L }

    private val h = Handler(Looper.getMainLooper())
    private var held = false
    private var taken = false                      // Home went down here: its release is taken too, and only then
    private var ownHomeUntil = 0L
    private val longHome = Runnable { held = true; tell(HomeLink.HELD) }

    /* What the launcher said: nothing is done before a yes */
    private var agreed = false
    private var catchHome = true

    private var launcher: Messenger? = null
    private var bound = false
    private val inbox = Messenger(Handler(Looper.getMainLooper()) { m ->
        when (m.what) {
            HomeLink.STATE -> { agreed = m.arg1 == 1; catchHome = m.arg2 == 1 }
            HomeLink.SLEEP -> if (Build.VERSION.SDK_INT >= 28) performGlobalAction(GLOBAL_ACTION_LOCK_SCREEN)
            HomeLink.SYSTEM_HOME -> androidHome()
            HomeLink.OFF -> disableSelf()
        }
        true
    })
    private val link = object : ServiceConnection {
        override fun onServiceConnected(n: ComponentName, b: IBinder) { launcher = Messenger(b); tell(HomeLink.HELLO) }
        override fun onServiceDisconnected(n: ComponentName) { launcher = null }      // Android starts it again
    }
    private fun tell(what: Int) {
        try { launcher?.send(Message.obtain(null, what).also { it.replyTo = inbox }) } catch (e: Exception) { Log.w(Web.TAG, "home button: $e") }
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        if (!bound) bound = bindService(Intent(this, HomeLink::class.java), link, Context.BIND_AUTO_CREATE)
    }
    override fun onDestroy() {
        h.removeCallbacksAndMessages(null)
        if (bound) try { unbindService(link) } catch (e: Exception) { }
        bound = false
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
        if (!agreed || SystemClock.uptimeMillis() < ownHomeUntil) return false
        taken = true
        held = false
        h.removeCallbacks(longHome)
        h.postDelayed(longHome, LONG_MS)
        return true
    }

    private fun shortHome() {
        // Settings, Home Button: APL Launcher, or the device's own
        if (!catchHome && !AppList.isDefaultHome(this)) { tell(HomeLink.HIDE); androidHome(); return }
        val i = Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT).putExtra(MainActivity.EXTRA_HOME, true)
        try { startActivity(i) } catch (e: Exception) { Log.w(Web.TAG, "home button: $e") }
    }

    /* The device's own Home. The key Android makes for it comes through here too: let through */
    private fun androidHome() {
        ownHomeUntil = SystemClock.uptimeMillis() + 700
        performGlobalAction(GLOBAL_ACTION_HOME)
    }
}
