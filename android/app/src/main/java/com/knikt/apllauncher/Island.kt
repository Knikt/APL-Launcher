package com.knikt.apllauncher

import android.content.Context
import android.graphics.PixelFormat
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.util.Log
import android.view.Gravity
import android.view.WindowManager
import android.webkit.WebView

/* The launcher's bubble over the app in front (2.0): the same one as on the Home Screen (launcher/js/bubble.js), alone
   on a small transparent page (android/web/island.html) at the top of the screen. It takes neither the remote nor the
   focus. Two users: a new song or a pause on the phone (PhoneMusic.kt), and an alert of the house (the launcher's
   page, homealerts.js, through Bridge.bubble), which is a card at the top right, taller with a camera's picture.
   It opens for a few seconds and its window goes: a film is never covered for long. On the Home Screen the page shows
   the bubble itself. Needs "draw over other apps", like the Control Center over the apps (Overlay.kt). */
object Island : Bridge.Host {
    private const val MOST_MS = 75_000L                 // whatever the page does, the window never stays longer
    private const val KEPT_MS = 3 * 60_000L             // the page is kept a little, so the next song shows at once
    private const val WAITING = 5
    private val h = Handler(Looper.getMainLooper())
    private var app: Context? = null
    private var web: WebView? = null
    private var shown = false
    private var tall = false                            // the window's height: a card with a picture needs more than the pill
    private var ready = false
    private val waiting = ArrayList<String>()           // alerts that came before the page had loaded
    private var after: (() -> Unit)? = null             // (2.1) the live doorbell, waiting for an alert to go
    private val release = Runnable { destroy() }
    private val removeNow = Runnable { remove() }

    override fun web() = web
    override fun isOverlay() = true
    fun isShown() = shown

    /** Once, from MainActivity. */
    fun init(ctx: Context) {
        if (app != null) return
        app = ctx.applicationContext
        PhoneMusic.onSong = { Web.onMain { if (PhoneMusic.over && !Overlay.isShown() && !LiveCard.isShown()) show() } }      // the Control Center has its own tile
    }

    /** An alert of the house, as APL.bubble.show takes it. False: nothing can be shown over the app in front. */
    fun alert(json: String): Boolean {
        if (!possible()) return false
        Web.onMain {
            if (LiveCard.isShown()) { if (held.size < WAITING) held.add(json); return@onMain }       // (2.1) told once the card has gone
            if (!show(true)) return@onMain
            if (ready) Web.event(web, "bubble", json) else if (waiting.size < WAITING) waiting.add(json)
        }
        return true
    }

    /* (2.1) One thing at a time at the top of the screen: the live doorbell (LiveCard.kt) and the alerts wait for each other */
    private val held = ArrayList<String>()
    fun whenFree(run: () -> Unit) { if (!shown || !tall) { remove(); run() } else after = run }
    fun flush() { val l = ArrayList(held); held.clear(); l.forEach { alert(it) } }

    /** What its page says: "ready" once loaded, "idle" when its bubble has gone. */
    fun state(s: String) {
        Web.onMain {
            if (s == "ready") {
                ready = true
                waiting.forEach { Web.event(web, "bubble", it) }
                waiting.clear()
            } else { h.removeCallbacks(removeNow); h.postDelayed(removeNow, 400) }
        }
    }

    /** The Home Screen came to the front: it shows the bubble itself. */
    fun launcherInFront() { Web.onMain { after = null; held.clear(); remove() } }

    /** An app is in front, on a screen that is on, and this device lets the launcher draw over it. */
    private fun possible(): Boolean {
        val c = app ?: return false
        return !MainActivity.resumed && (Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(c)) &&
            (c.getSystemService(Context.POWER_SERVICE) as PowerManager).isInteractive
    }

    private fun height(c: Context, card: Boolean): Int {
        val m = c.resources.displayMetrics
        return (maxOf(m.widthPixels, m.heightPixels) * 9 / 16 * (if (card) 0.48f else 0.26f)).toInt()
    }

    private fun show(card: Boolean = false): Boolean {
        val c = app ?: return false
        if (!possible()) return false
        h.removeCallbacks(removeNow)
        h.removeCallbacks(release)
        h.postDelayed(removeNow, MOST_MS)
        if (shown) {
            if (card && !tall) (web?.layoutParams as? WindowManager.LayoutParams)?.let { it.height = height(c, true); tall = true; try { wm(c).updateViewLayout(web, it) } catch (e: Exception) { Log.w(Web.TAG, "bubble: $e") } }
            return true
        }
        val fresh = web == null
        if (fresh) web = Web.create(c, "file:///android_asset/app/island.html", Bridge(c, this)) { pageGone(it) }
        val lp = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT, height(c, card),
            if (Build.VERSION.SDK_INT >= 26) WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY else @Suppress("DEPRECATION") WindowManager.LayoutParams.TYPE_PHONE,
            // Not FLAG_NOT_TOUCHABLE: Android 12 and later then makes the window 80 % transparent (touches pass through it),
            // and a TV has no touch screen. Not focusable: the remote's keys stay with the app in front.
            // Android hides it over its own Settings (they hide every app's overlay, on purpose).
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
            PixelFormat.TRANSLUCENT)
        lp.gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
        try { wm(c).addView(web, lp) } catch (e: Exception) { Log.w(Web.TAG, "bubble: $e"); destroy(); return false }
        shown = true
        tall = card
        LiveCapsule.check()                             // (2.1) it gives its place
        web?.onResume()
        if (!fresh) PhoneMusic.front(this, true)        // a new page asks for the song itself
        return true
    }

    private fun remove() {
        h.removeCallbacks(removeNow)
        if (!shown) return
        shown = false
        LiveCapsule.check()
        PhoneMusic.front(this, false)
        app?.let { try { wm(it).removeView(web) } catch (e: Exception) { Log.w(Web.TAG, "bubble: $e") } }
        web?.onPause()
        h.postDelayed(release, KEPT_MS)
        after?.let { after = null; h.post(it) }
    }

    private fun destroy() {
        remove()
        h.removeCallbacks(release)
        PhoneMusic.forgetPage(this)
        web?.let { it.removeJavascriptInterface("APLAndroid"); it.destroy() }
        web = null
        ready = false
        waiting.clear()
    }

    /* Its page was closed by Android (Web.kt): the window goes with it, the next bubble makes a new one. */
    private fun pageGone(w: WebView) { if (web === w) destroy() else w.destroy() }

    private fun wm(c: Context) = c.getSystemService(Context.WINDOW_SERVICE) as WindowManager
}
