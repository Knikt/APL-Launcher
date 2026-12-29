package com.knikt.apllauncher.home

import android.accessibilityservice.AccessibilityService
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.TextView

/* (2.0) The picture off, the sound on. Android has no order for it that every TV takes, so a black window covers
   everything, the app and its sound going on under it: an OLED panel turns its pixels off there, another one gets its
   lowest light. The window takes no focus: the app under it doesn't pause.
   It never stays: any button but volume and power removes it (KeyService.onKeyEvent), so do a touch, the screen turned
   off, 12 hours, and Android itself when this service stops or crashes, since the window belongs to it.
   The same way, a line of text for a moment (the sleep timer, Home Assistant): Android hides the toasts of an app that
   isn't in front. */
class Curtain(private val s: AccessibilityService) {
    private val h = Handler(Looper.getMainLooper())
    private var black: View? = null
    private var note: View? = null
    private val end = Runnable { hide() }
    private val noteEnd = Runnable { drop(note); note = null }
    private var screen: BroadcastReceiver? = null

    val isUp get() = black != null

    fun show(): Boolean {
        if (black != null) return true
        if (Build.VERSION.SDK_INT < 22) return false                // no such window before Android 5.1
        val v = View(s)
        v.setBackgroundColor(Color.BLACK)
        v.setOnTouchListener { _, _ -> hide(); true }
        val lp = window(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON or WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS or WindowManager.LayoutParams.FLAG_FULLSCREEN, PixelFormat.OPAQUE)
        lp.screenBrightness = WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_OFF
        @Suppress("DEPRECATION")
        v.systemUiVisibility = View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
        if (!add(v, lp)) return false
        black = v
        h.postDelayed(end, LIMIT_MS)
        // The device put to sleep (power, the sleep timer) and woken up: with its picture
        val r = object : BroadcastReceiver() { override fun onReceive(c: Context, i: Intent) { hide() } }
        try {
            val f = IntentFilter(Intent.ACTION_SCREEN_OFF)
            if (Build.VERSION.SDK_INT >= 33) s.registerReceiver(r, f, Context.RECEIVER_NOT_EXPORTED) else s.registerReceiver(r, f)
            screen = r
        } catch (e: Exception) { Log.w(Link.TAG, "screen off: $e") }
        return true
    }

    fun hide() {
        h.removeCallbacks(end)
        screen?.let { try { s.unregisterReceiver(it) } catch (e: Exception) {} }
        screen = null
        val v = black
        black = null
        drop(v)
    }

    fun say(text: String?) {
        if (text.isNullOrEmpty() || Build.VERSION.SDK_INT < 22) return
        h.removeCallbacks(noteEnd)
        drop(note); note = null
        val t = TextView(s)
        t.text = text.take(160)
        t.setTextColor(Color.WHITE)
        t.setTextSize(TypedValue.COMPLEX_UNIT_PX, px(28f))
        t.setPadding(px(36f).toInt(), px(20f).toInt(), px(36f).toInt(), px(20f).toInt())
        t.background = GradientDrawable().apply { setColor(0xE61C1C20.toInt()); cornerRadius = px(40f) }
        val lp = window(WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE, PixelFormat.TRANSLUCENT)
        lp.gravity = Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
        lp.y = px(80f).toInt()
        if (!add(t, lp)) return
        note = t
        h.postDelayed(noteEnd, 2600L)
    }

    fun clear() { hide(); h.removeCallbacks(noteEnd); drop(note); note = null }

    /* The launcher's own measure: a screen 1920 wide */
    private fun px(v: Float) = v * s.resources.displayMetrics.widthPixels / 1920f
    private fun window(w: Int, ht: Int, flags: Int, format: Int) = WindowManager.LayoutParams(w, ht,
        if (Build.VERSION.SDK_INT >= 22) WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY else 0,
        flags or WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN, format)
    private fun add(v: View, lp: WindowManager.LayoutParams): Boolean = try { wm().addView(v, lp); true } catch (e: Exception) { Log.w(Link.TAG, "window: $e"); false }
    private fun drop(v: View?) { if (v != null) try { wm().removeView(v) } catch (e: Exception) { Log.w(Link.TAG, "window: $e") } }
    private fun wm() = s.getSystemService(Context.WINDOW_SERVICE) as WindowManager

    companion object { private const val LIMIT_MS = 12 * 3600 * 1000L }
}
