package com.knikt.apllauncher

import android.content.Context
import android.graphics.PixelFormat
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import android.view.Gravity
import android.view.KeyEvent
import android.view.WindowManager
import android.webkit.WebView
import android.widget.FrameLayout
import org.json.JSONObject

/* The live doorbell over the app in front (2.1): the card of the Home Screen (launcher/js/livecard.js) in a window of
   its own (android/web/live.html), with the remote for as long as it is there, as the Control Center has it
   (Overlay.kt). The launcher's page, which goes on behind the app, decides who may ring and what a door is
   (launcher/js/doorbell.js) and gives it here through Bridge.liveCard: nothing is kept, and nothing of it is logged
   (Home Assistant's address and token are in it).

   What plays is paused only if Android says that something plays (AudioManager.isMusicActive), with the Pause key and
   never the Play/Pause one: it cannot start anything. It goes on with Continue only if the sound did stop after our
   key. Nobody answered: it stays paused.

   One thing at a time at the top of the screen: the card waits for an alert's bubble (Island.kt) to go, and the alerts
   that come meanwhile wait for the card. Its page is closed with it: the stream, its decoder and its timers too. */
object LiveCard : Bridge.Host {
    private const val MOST_MS = 90_000L                 // the page says when it is over (a minute); past this without a key, the window goes anyway
    private const val PAUSED_MS = 3_000L                // how long the app has to obey the Pause key
    private val h = Handler(Looper.getMainLooper())
    private var app: Context? = null
    private var root: FrameLayout? = null
    private var web: WebView? = null
    private var card = ""
    private var ready = false
    private var paused = false
    private val late = Runnable { close("late") }

    override fun web() = web
    override fun isOverlay() = true
    fun isShown() = root != null

    /** From the launcher's page. False: it cannot be shown here, the free card shows (homealerts.js). */
    fun show(c: Context, json: String): Boolean {
        val a = c.applicationContext
        app = a
        if (!possible(a) || Overlay.isShown()) return false
        val o = try { JSONObject(json) } catch (e: Exception) { return false }
        Web.onMain {
            if (root != null) { Web.event(web, "again", JSONObject.quote(o.optString("key"))); return@onMain }     // rung again
            Island.whenFree { if (root == null && possible(a) && !Overlay.isShown()) open(a, o) }
        }
        return true
    }

    private fun possible(c: Context) = !MainActivity.resumed && (Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(c)) &&
        (c.getSystemService(Context.POWER_SERVICE) as PowerManager).isInteractive

    private fun open(c: Context, o: JSONObject) {
        card = o.toString().replace("\u2028", " ").replace("\u2029", " ")
        ready = false
        paused = false
        val frame = object : FrameLayout(c) {
            override fun dispatchKeyEvent(e: KeyEvent): Boolean {
                if (!ready && e.keyCode == KeyEvent.KEYCODE_BACK) { if (e.action == KeyEvent.ACTION_UP) close("go"); return true }
                rearm()
                // The film's own keys: they answer the card the way Continue does
                when (e.keyCode) {
                    KeyEvent.KEYCODE_MEDIA_PLAY, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> { if (e.action == KeyEvent.ACTION_UP) close("go"); return true }
                }
                if (Web.dispatch(web, e)) return true
                return super.dispatchKeyEvent(e)
            }
        }
        val w = Web.create(c, "file:///android_asset/app/live.html", Bridge(c, this)) { pageGone(it) }
        frame.addView(w, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        val lp = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT,
            if (Build.VERSION.SDK_INT >= 26) WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY else @Suppress("DEPRECATION") WindowManager.LayoutParams.TYPE_PHONE,
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED or WindowManager.LayoutParams.FLAG_FULLSCREEN,
            PixelFormat.TRANSLUCENT)
        lp.gravity = Gravity.TOP or Gravity.START
        root = frame
        web = w
        LiveCapsule.check()
        try { wm(c).addView(frame, lp) } catch (e: Exception) { Log.w(Web.TAG, "live card: ${e.javaClass.simpleName}"); root = null; drop(); return }
        w.requestFocus()
        rearm()
        if (o.optBoolean("pause")) pause()
    }
    private fun rearm() { h.removeCallbacks(late); h.postDelayed(late, MOST_MS) }

    /** What the card's page says: "ready" once loaded, "go" (Continue, Back), "late" (nobody answered) or "gone". */
    fun state(s: String) {
        Web.onMain {
            if (root == null) return@onMain
            if (s == "ready") { ready = true; Web.event(web, "live", card); card = ""; if (paused) Web.event(web, "paused", "true") } else close(s)
        }
    }

    /** The Home Screen came to the front: it shows its own card from now on, and the app in front has gone with its film. */
    fun launcherInFront() { Web.onMain { if (root != null) close("gone") } }

    /* ---------- what plays ---------- */
    private fun audio() = app!!.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private fun press(code: Int) {
        val t = SystemClock.uptimeMillis()
        audio().dispatchMediaKeyEvent(KeyEvent(t, t, KeyEvent.ACTION_DOWN, code, 0))
        audio().dispatchMediaKeyEvent(KeyEvent(t, t, KeyEvent.ACTION_UP, code, 0))
    }
    private fun pause() {
        if (!audio().isMusicActive) return                      // nothing plays, or nothing that says so: no key
        press(KeyEvent.KEYCODE_MEDIA_PAUSE)
        val from = SystemClock.uptimeMillis()
        h.postDelayed(object : Runnable {
            override fun run() {
                if (root == null) return
                if (!audio().isMusicActive) { paused = true; if (ready) Web.event(web, "paused", "true") }
                else if (SystemClock.uptimeMillis() - from < PAUSED_MS) h.postDelayed(this, 200)
            }
        }, 200)
    }

    private fun close(why: String) {
        val r = root ?: return
        val again = paused && why == "go"
        h.removeCallbacks(late)
        root = null
        paused = false
        card = ""
        try { wm(r.context).removeView(r) } catch (e: Exception) { Log.w(Web.TAG, "live card: ${e.javaClass.simpleName}") }
        drop()
        if (again) h.postDelayed({ if (!MainActivity.resumed) press(KeyEvent.KEYCODE_MEDIA_PLAY) }, 250)      // once the app has the remote back
        Island.flush()
        LiveCapsule.check()
    }
    private fun drop() { web?.let { (it.parent as? FrameLayout)?.removeView(it); it.removeJavascriptInterface("APLAndroid"); it.destroy() }; web = null; ready = false }

    /* Its page was closed by Android (Web.kt): the window goes with it. */
    private fun pageGone(w: WebView) { if (web === w) close("gone") else w.destroy() }

    private fun wm(c: Context) = c.getSystemService(Context.WINDOW_SERVICE) as WindowManager
}
