package com.knikt.apllauncher

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.text.TextUtils
import android.util.Base64
import android.util.Log
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/* Live Activities over the app in front (2.1): the capsule of the Home Screen (launcher/js/activities.js), drawn with
   Android's own views in a window of its own size: a page would keep a browser open for the length of a match. The
   launcher's page, which goes on behind the app, says what it shows (Bridge.liveCapsule) and when it is over; here only
   the timer counts down. It takes neither the remote nor the focus: the app in front keeps every key.

   It steps aside for the bubble (Island.kt), the live doorbell (LiveCard.kt) and the Control Center (Overlay.kt), it
   moves by a few pixels each minute (OLED screens), and leaves by itself when the page has said nothing for a while:
   a score nobody follows any more would be wrong. */
object LiveCapsule {
    private const val STALE_MS = 12 * 60_000L           // the page says it again every five minutes
    private const val MOST_TEXT = 60
    private val DRIFT = arrayOf(0 to 0, 7 to 3, -6 to 5, 3 to 8, -9 to 2, 10 to 6, -3 to 9, 5 to 1)
    private val h = Handler(Looper.getMainLooper())
    private val net by lazy { Executors.newSingleThreadExecutor() }
    private val pictures = object : LinkedHashMap<String, Bitmap>(8, 0.75f, true) {
        override fun removeEldestEntry(e: MutableMap.MutableEntry<String, Bitmap>?) = size > 8
    }
    private val asked = HashSet<String>()

    /** One activity. end: a timer, counted here; otherwise what the page wrote. */
    class Item(o: JSONObject) {
        val match = o.optString("kind") == "match"
        val icon: String = o.optString("icon").let { if (it.startsWith("data:image/png;base64,") && it.length < 40_000) it else "" }
        val color = try { Color.parseColor(o.optString("color")) } catch (e: Exception) { Color.WHITE }
        val text = o.optString("text").take(MOST_TEXT)
        val end = o.optLong("end")
        val mid = o.optString("mid").take(24)
        val live = o.optBoolean("live")
        val home = Side(o.optJSONObject("h"))
        val away = Side(o.optJSONObject("a"))
    }
    class Side(o: JSONObject?) {
        val logo: String = (o?.optString("p") ?: "").let { if (LOGO.matches(it)) it else "" }
        val score = (o?.optString("t") ?: "").take(6)
        val name = (o?.optString("b") ?: "").take(5)
    }
    private val LOGO = Regex("^https://a\\.espncdn\\.com/[!-~]{1,300}$")

    private var app: Context? = null
    private var items: List<Item> = emptyList()
    private var saidAt = 0L
    private var row: LinearLayout? = null
    private var clock: TextView? = null
    private val tick = Runnable { draw(false) }

    /** What the page shows of itself, two at most; an empty list takes it away. */
    fun parse(json: String): List<Item> = try { JSONArray(json).let { a -> (0 until minOf(a.length(), 2)).map { Item(a.getJSONObject(it)) } } } catch (e: Exception) { emptyList() }

    fun show(c: Context, json: String) {
        val l = parse(json)
        Web.onMain { app = c.applicationContext; items = l; saidAt = System.currentTimeMillis(); draw(true) }
    }
    /** Something else came to the top of the screen, or left it. */
    fun check() { h.post { if (items.isNotEmpty() || row != null) draw(false) } }
    fun launcherInFront() { h.post { items = emptyList(); remove() } }

    /** The window may be there: an app in front, on a screen that is on, and nothing else of the launcher's over it. */
    private fun allowed(c: Context) = !MainActivity.resumed && (Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(c)) &&
        (c.getSystemService(Context.POWER_SERVICE) as PowerManager).isInteractive && !Overlay.isShown() && !LiveCard.isShown() && !Island.isShown()

    fun time(ms: Long): String {
        val s = maxOf(0L, (ms + 999) / 1000)
        return if (s >= 3600) "%d:%02d:%02d".format(s / 3600, s / 60 % 60, s % 60) else "%d:%02d".format(s / 60, s % 60)
    }

    private fun draw(fresh: Boolean) {
        h.removeCallbacks(tick)
        val c = app ?: return
        val now = System.currentTimeMillis()
        val was = items.size
        items = items.filter { if (it.end > 0) it.end > now else now - saidAt < STALE_MS }
        if (items.isEmpty()) { remove(); return }
        if (!allowed(c)) { remove(); h.postDelayed(tick, 15_000); return }
        if (row == null || fresh || was != items.size) build(c)
        if (items[0].end > 0) clock?.text = time(items[0].end - now)
        move()
        h.postDelayed(tick, if (items[0].end > 0) 1000 - now % 1000 + 10 else 15_000)
    }

    /* ---------- the views ---------- */
    private var unit = 1f                               // one pixel of a 1080p screen
    private fun px(n: Int) = Math.round(n * unit)
    private fun round(color: Int) = GradientDrawable().apply { setColor(color); cornerRadius = px(26).toFloat(); setStroke(maxOf(1, px(1)), 0x1FFFFFFF) }
    private fun words(c: Context, s: String, size: Int, color: Int, bold: Boolean) = TextView(c).apply {
        text = s; setTextColor(color); setTextSize(TypedValue.COMPLEX_UNIT_PX, size * unit); maxLines = 1; ellipsize = TextUtils.TruncateAt.END; maxWidth = px(520); includeFontPadding = false
        typeface = if (bold) Typeface.create("sans-serif-medium", Typeface.BOLD) else Typeface.create("sans-serif-medium", Typeface.NORMAL)
    }
    private fun LinearLayout.put(v: View, w: Int, height: Int, left: Int = 0, right: Int = 0) = addView(v, LinearLayout.LayoutParams(w, height).apply { gravity = Gravity.CENTER_VERTICAL; leftMargin = px(left); rightMargin = px(right) })
    private val WRAP = LinearLayout.LayoutParams.WRAP_CONTENT

    private fun crest(c: Context, box: LinearLayout, s: Side) {
        val b = if (s.logo.isEmpty()) null else pictures[s.logo]
        if (b != null) box.put(ImageView(c).apply { setImageBitmap(b) }, px(34), px(34))
        else { box.put(words(c, s.name, 19, 0xCCEBEBF5.toInt(), true), WRAP, WRAP); if (s.logo.isNotEmpty()) fetch(s.logo) }
    }
    private fun sign(c: Context, box: LinearLayout, i: Item, right: Int) {
        val b = try { Base64.decode(i.icon.substringAfter(","), Base64.DEFAULT).let { BitmapFactory.decodeByteArray(it, 0, it.size) } } catch (e: Exception) { null } ?: return
        box.put(ImageView(c).apply { setImageBitmap(b) }, px(30), px(30), 0, right)
    }
    private fun build(c: Context) {
        val m = c.resources.displayMetrics
        unit = maxOf(m.widthPixels, m.heightPixels) / 1920f
        val r = row ?: LinearLayout(c).apply { orientation = LinearLayout.HORIZONTAL }
        r.removeAllViews()
        clock = null
        val i = items[0]
        val pill = LinearLayout(c).apply { gravity = Gravity.CENTER_VERTICAL; background = round(0xF0000000.toInt()); setPadding(px(14), 0, px(if (i.match) 14 else 19), 0) }
        if (i.match) {
            crest(c, pill, i.home)
            pill.put(words(c, i.home.score, 25, Color.WHITE, true), WRAP, WRAP, 11, 11)
            pill.put(words(c, i.mid, 20, if (i.live) 0xFF30D158.toInt() else 0xA8EBEBF5.toInt(), false), WRAP, WRAP)
            pill.put(words(c, i.away.score, 25, Color.WHITE, true), WRAP, WRAP, 11, 11)
            crest(c, pill, i.away)
        } else {
            sign(c, pill, i, 11)
            val t = words(c, if (i.end > 0) time(i.end - System.currentTimeMillis()) else i.text, 23, if (i.end > 0) i.color else Color.WHITE, false)
            if (i.end > 0) { t.fontFeatureSettings = "tnum"; clock = t }
            pill.put(t, WRAP, WRAP)
        }
        r.addView(pill, LinearLayout.LayoutParams(WRAP, px(52)))
        items.getOrNull(1)?.let { o ->
            val dot = LinearLayout(c).apply { gravity = Gravity.CENTER; background = round(0xF0000000.toInt()) }
            if (o.match) crest(c, dot, o.home) else sign(c, dot, o, 0)
            r.addView(dot, LinearLayout.LayoutParams(px(52), px(52)).apply { leftMargin = px(9) })
        }
        if (row != null) return
        val lp = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT,
            if (Build.VERSION.SDK_INT >= 26) WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY else @Suppress("DEPRECATION") WindowManager.LayoutParams.TYPE_PHONE,
            // As the bubble's window (Island.kt): never the focus, so never a key of the app in front
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
            PixelFormat.TRANSLUCENT)
        lp.gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
        lp.y = px(24)
        try { wm(c).addView(r, lp); row = r; moved = -1 } catch (e: Exception) { Log.w(Web.TAG, "capsule: $e"); items = emptyList() }
    }
    private var moved = -1
    private fun move() {
        val r = row ?: return
        val n = (System.currentTimeMillis() / 60_000 % DRIFT.size).toInt()
        if (n == moved) return
        moved = n
        val lp = r.layoutParams as WindowManager.LayoutParams
        lp.x = px(DRIFT[n].first); lp.y = px(24 + DRIFT[n].second)
        try { wm(r.context).updateViewLayout(r, lp) } catch (e: Exception) {}
    }
    private fun remove() {
        h.removeCallbacks(tick)
        val r = row ?: return
        row = null; clock = null
        try { wm(r.context).removeView(r) } catch (e: Exception) { Log.w(Web.TAG, "capsule: $e") }
    }

    /* A team's badge, asked once: the page checked the address, and only this one site is read */
    private fun fetch(url: String) {
        if (!asked.add(url)) return
        if (asked.size > 60) asked.clear()
        net.execute {
            val b = try {
                val k = URL(url).openConnection() as HttpURLConnection
                k.connectTimeout = 8000; k.readTimeout = 8000; k.instanceFollowRedirects = false
                try { if (k.responseCode == 200 && k.contentLength < 400_000) BitmapFactory.decodeStream(k.inputStream) else null } finally { k.disconnect() }
            } catch (e: Exception) { null }
            if (b != null) h.post { pictures[url] = b; if (row != null) draw(true) }
        }
    }

    private fun wm(c: Context) = c.getSystemService(Context.WINDOW_SERVICE) as WindowManager
}
