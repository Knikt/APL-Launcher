package com.knikt.apllauncher.home

import android.accessibilityservice.AccessibilityService
import android.app.ActivityManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.view.KeyEvent
import android.view.accessibility.AccessibilityEvent

/* The remote over every app, for APL Launcher, without root (turned on in Settings › Accessibility, or with adb):
   - Home held: APL Launcher's Control Center over the app in front (with "draw over other apps"), else the
     launcher with its Control Center; with the launcher in front, its own Control Center.
   - ⏯ in an app: the Control Center too, unless the launcher's Settings › Remote say "Play and Pause".
   - Home pressed: APL Launcher. Android TV 12+ and Google TV keep their own launcher on the Home button
     whatever the default (tried on Android TV 14), so this service opens APL Launcher itself ("catchHome",
     the user's choice), and again whenever the device's own home comes up on its own (an app closed, the
     device started), unless the launcher's Smart Hub tile asked for it.
   - The app in front: told to the launcher (App Switcher), and Close Unused Apps (10 minutes in the background).
   - (2.0) The buttons chosen in the launcher's Remote Buttons page (Buttons.kt), and the picture off (Curtain.kt).
   Only key presses and the name of the app in front are seen: no window content (key_service.xml). */
class KeyService : AccessibilityService() {
    companion object {
        @Volatile var instance: KeyService? = null
        private const val LONG_MS = 600L
        private const val TWICE_MS = 800L          // Home twice, as the launcher counts it (launcher.js)
        private const val IDLE_MS = 10 * 60 * 1000L
    }

    private val h = Handler(Looper.getMainLooper())
    private var front = ""
    private var homeLong = false
    private var apltvAt = 0L                      // Home last sent to APL TV's own Home page
    private var ownHomeUntil = 0L
    private var stockUntil = 0L
    private var homes = setOf<String>()
    private val activities = HashMap<String, Boolean>()
    private val leftAt = HashMap<String, Long>()
    private val longHome = Runnable { homeLong = true; onLongHome() }
    private val buttons = Buttons()
    private val press = Press({ r, ms -> h.postDelayed(r, ms) }, { r -> h.removeCallbacks(r) }, { a -> h.post { act(a) } })
    private val curtain = Curtain(this)
    private val taken = HashSet<Int>()            // keys taken when they went down: their release is taken too, and only theirs
    private var learnUntil = 0L                   // the launcher waits for the button to change
    private val idleCheck = object : Runnable {
        override fun run() { closeIdle(); h.postDelayed(this, 60 * 1000L) }
    }
    private val debug get() = (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
        homes = Link.otherHomes(this)
        // Android 14 lets an app close only its own processes (tried: "Invalid packageName"): root's job there
        if (Build.VERSION.SDK_INT < 34) h.postDelayed(idleCheck, 60 * 1000L)
        buttons.read(Link.call(this, "connected")?.getString("buttons"))        // an older launcher answers nothing: no button taken
        Log.i(Link.TAG, "on (other launchers: $homes)")
    }

    override fun onDestroy() {
        instance = null
        curtain.clear()
        h.removeCallbacksAndMessages(null)
        Link.call(this, "disconnected")
        super.onDestroy()
    }

    override fun onInterrupt() {}

    /* ---------- what the launcher asks (CommandReceiver) ---------- */
    fun command(c: String) {
        when {
            c == "sleep" -> if (Build.VERSION.SDK_INT >= 28) performGlobalAction(GLOBAL_ACTION_LOCK_SCREEN)
            c.startsWith("global:") -> performGlobalAction(when (c.substring(7)) {
                "home" -> GLOBAL_ACTION_HOME
                "back" -> GLOBAL_ACTION_BACK
                "recents" -> GLOBAL_ACTION_RECENTS
                "notifications" -> GLOBAL_ACTION_NOTIFICATIONS
                "power" -> GLOBAL_ACTION_POWER_DIALOG
                else -> return
            })
            // The launcher's Smart Hub tile opens the device's own home on purpose: it stays there that long
            c.startsWith("buttons:") -> buttons.read(c.substring(8))
            c.startsWith("learn:") -> learnUntil = SystemClock.uptimeMillis() + Math.min(c.substring(6).toLongOrNull() ?: 0L, 60 * 1000L)
            c == "curtain" -> if (!curtain.show()) curtain.say(Link.call(this, "refused")?.getString("text"))
            c.startsWith("note:") -> curtain.say(c.substring(5))
            c.startsWith("allowStock:") -> c.substring(11).toLongOrNull()?.let { stockUntil = SystemClock.uptimeMillis() + Math.min(it, 3600 * 1000L) }
        }
    }

    /* ---------- the app in front ---------- */
    override fun onAccessibilityEvent(e: AccessibilityEvent) {
        if (e.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return
        val pkg = e.packageName?.toString() ?: return
        val cls = e.className?.toString() ?: return
        if (pkg == front || !isActivity(pkg, cls)) return       // a toast, a dialog, the keyboard…
        val now = SystemClock.uptimeMillis()
        if (front.isNotEmpty()) leftAt[front] = now
        leftAt.remove(pkg)
        front = pkg
        val home = homes.contains(pkg)
        Link.call(this, "front", pkg, Bundle().apply { putBoolean("home", home) })
        // The device's own home came up by itself (an app closed, the device started): APL Launcher instead.
        // Not told as a Home press: Google TV's home comes up twice on waking, read as Home twice (App Switcher)
        if (home && now > stockUntil) {
            val st = Link.state(this)
            if (st.ok && st.catchHome && st.homeReturn) h.postDelayed({ if (front == pkg) Link.open(this, false) }, 120)
        }
    }

    private fun isActivity(pkg: String, cls: String): Boolean {
        val key = "$pkg/$cls"
        activities[key]?.let { return it }
        val yes = try { packageManager.getActivityInfo(ComponentName(pkg, cls), 0); true } catch (e: Exception) { false }
        activities[key] = yes
        return yes
    }

    /* ---------- the remote ---------- */
    override fun onKeyEvent(e: KeyEvent): Boolean {
        // Anything wrong in what is new: the key goes on to Android and the app, as without this service
        try { if (onChosen(e)) return true } catch (x: Exception) { Log.w(Link.TAG, "button ${e.keyCode}: $x") }
        return when (e.keyCode) {
            KeyEvent.KEYCODE_HOME -> onHome(e)
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> onPlayPause(e)
            else -> false
        }
    }

    /* (2.0) The picture off, the button to change, then the buttons with a use of their own. Nothing chosen and the
       picture on: false at once, and the key goes its way as before. */
    private fun onChosen(e: KeyEvent): Boolean {
        val code = e.keyCode
        if (e.action == KeyEvent.ACTION_UP) {
            if (!taken.remove(code)) return false
            press.up(code, e.isCanceled)
            return true
        }
        if (e.action != KeyEvent.ACTION_DOWN) return false
        if (e.repeatCount > 0) return taken.contains(code)
        // The first button brings the picture back and does nothing else; volume, mute and power do their job in the dark
        if (curtain.isUp && !Buttons.soundOrPower(code)) { curtain.hide(); taken.add(code); return true }
        if (SystemClock.uptimeMillis() < learnUntil) {
            val free = !Buttons.kept(code)
            Link.call(this, "learned", code.toString(), Bundle().apply { putString("name", KeyEvent.keyCodeToString(code)) })
            // The launcher hears of the others too, to say that they keep their job, which they do
            if (free || code == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE) { if (free) learnUntil = 0L; taken.add(code); return true }
            return false
        }
        val c = buttons.of(code) ?: return false
        if (!Link.installed(this)) return false
        taken.add(code)
        press.down(code, c)
        return true
    }

    /* What a chosen button does. One that can't: the launcher comes to the front instead. */
    private fun act(a: String) {
        Log.i(Link.TAG, "button: ${a.substringBefore(':')}")
        try {
            when (a.substringBefore(':')) {
                "none" -> {}
                "launcher" -> Link.open(this, true)
                "controlcenter" -> {
                    val st = Link.state(this)
                    if (st.overlay) Link.call(this, "hideOverlay") else if (st.resumed) Link.call(this, "key", "403") else controlCenter()
                }
                "switcher", "sources", "search", "screensaver" -> Link.open(this, false, a)
                "screenoff" -> {
                    if (Link.state(this).overlay) Link.call(this, "hideOverlay")
                    if (!curtain.show()) curtain.say(Link.call(this, "refused")?.getString("text"))
                }
                "sleeptimer" -> curtain.say(Link.call(this, "timer")?.getString("text"))
                "app" -> openApp(a.substring(4))
                "source" -> openInput(a.substring(7))
                "ha" -> Link.call(this, "home", a.substring(3))       // the answer comes back as a note
            }
        } catch (x: Exception) { Log.w(Link.TAG, "button: $x"); Link.open(this, false) }
    }
    private fun openApp(id: String) {
        if (id.startsWith("apl.")) { Link.open(this, false, "open:$id"); return }       // one of the launcher's own tiles
        if (id == front && !Link.state(this).overlay) return
        val i = packageManager.getLeanbackLaunchIntentForPackage(id) ?: packageManager.getLaunchIntentForPackage(id)
        if (i == null) { Link.open(this, false); return }                              // deleted since
        startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED))
    }
    private fun openInput(id: String) {
        val b = Link.call(this, "input", id)
        val uri = b?.getString("uri") ?: ""
        val type = b?.getString("type")
        if (uri.isEmpty()) { Link.open(this, false, "sources"); return }
        try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(uri)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        catch (x: Exception) { startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(Uri.parse(uri), type).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    }

    private fun onHome(e: KeyEvent): Boolean {
        if (debug) Log.d(Link.TAG, "home action=${e.action} repeat=${e.repeatCount} flags=${Integer.toHexString(e.flags)} long=$homeLong")
        // Android's own Home, sent just now by this service: through, or it would come back here forever
        if (SystemClock.uptimeMillis() < ownHomeUntil) return false
        // No APL Launcher to talk to: Home is Android's
        if (!Link.installed(this)) return false
        if (e.action == KeyEvent.ACTION_DOWN) {
            if (e.repeatCount == 0) { homeLong = false; h.removeCallbacks(longHome); h.postDelayed(longHome, LONG_MS) }
            // Android marks the held key itself (its long-press delay): no need to wait for the timer
            else if (!homeLong && (e.flags and KeyEvent.FLAG_LONG_PRESS) != 0) { h.removeCallbacks(longHome); longHome.run() }
            return true
        }
        if (e.action == KeyEvent.ACTION_UP) {
            h.removeCallbacks(longHome)
            if (!homeLong) shortHome()
            homeLong = false
        }
        return true
    }

    private fun shortHome() {
        val st = Link.state(this)
        if (st.overlay) Link.call(this, "hideOverlay")
        // Home in APL TV: its own Home page first; on that page at rest APL TV goes back to the launcher itself.
        // A second press right after one sent there: the App Switcher, as Home twice everywhere else.
        val now = SystemClock.uptimeMillis()
        if (st.ok && st.apltvHome && front == Link.APLTV) {
            if (now - apltvAt < TWICE_MS) { apltvAt = 0; Link.open(this, true, "switcher"); return }
            if (Link.apltvHome(this)) { apltvAt = now; return }
        }
        if (st.ok && st.catchHome && !Link.launcherIsHome(this)) { Link.open(this, true); return }
        androidHome()
    }

    private fun androidHome() {
        ownHomeUntil = SystemClock.uptimeMillis() + 700
        performGlobalAction(GLOBAL_ACTION_HOME)
    }

    private fun onLongHome() {
        val st = Link.state(this)
        if (!st.ok) return
        if (st.resumed) { Link.call(this, "key", "403"); return }        // the launcher's own Control Center
        controlCenter()
    }

    /* Over the app in front when the launcher may draw over apps, else the launcher with its Control Center */
    private fun controlCenter() {
        val r = Link.call(this, "cc")?.getString("result")
        if (r != "ok") Link.open(this, false, "controlcenter")
    }

    private fun onPlayPause(e: KeyEvent): Boolean {
        if (front.isEmpty() || front == Link.LAUNCHER || homes.contains(front)) return false
        val st = Link.state(this)
        if (!st.ok || st.resumed || st.overlay || st.playPause) return false   // the page in front has it, or the app
        if (e.action == KeyEvent.ACTION_UP) controlCenter()
        return true
    }

    /* ---------- Close Unused Apps ---------- */
    private fun closeIdle() {
        val now = SystemClock.uptimeMillis()
        val old = leftAt.filter { now - it.value > IDLE_MS && it.key != front && it.key != Link.LAUNCHER && it.key != packageName && !homes.contains(it.key) }.keys
        // The launcher is asked only when an app has waited long enough, not every minute all day: each time, Android had
        // to start it again if it had closed it to give the memory to the app in front
        if (old.isEmpty()) return
        val st = Link.state(this)
        val am = getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        for (pkg in old) {
            // (1.3.16) not APL TV with Keep APL TV Open (#88): it comes back at once from the launcher. Asked again in 10 min.
            if (!st.idleClose || (st.keepApltv && pkg == Link.APLTV)) { leftAt[pkg] = now; continue }
            leftAt.remove(pkg)
            try { am.killBackgroundProcesses(pkg); Log.i(Link.TAG, "closed after 10 min in the background: $pkg") } catch (e: Exception) {}
        }
    }
}
