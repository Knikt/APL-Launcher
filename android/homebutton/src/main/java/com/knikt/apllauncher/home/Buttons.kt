package com.knikt.apllauncher.home

import android.view.KeyEvent
import org.json.JSONObject

/* (2.0) The remote's buttons, each doing what was chosen in the launcher (Settings › Remote and Devices › Remote
   Buttons): what each does pressed and held, and the ones never given away. Nothing here touches the screen or the
   service, so it is tried on a PC. Nothing chosen: the list is empty and no key is taken. */
class Buttons {
    class Choice(val press: String, val hold: String)

    @Volatile private var list: Map<Int, Choice> = emptyMap()

    fun of(code: Int): Choice? = list[code]
    val size get() = list.size

    /* {"k183": {"s": "app:com.netflix.ninja", "l": "screenoff"}}: s pressed, l held (js/buttons.js). "k" + Android's key
       code: the same setting copied from a Samsung screen has other codes, left out here. Anything not understood is
       left out too, and its button stays the app's. */
    fun read(json: String?) {
        val out = HashMap<Int, Choice>()
        try {
            val o = JSONObject(if (json.isNullOrEmpty()) "{}" else json)
            for (key in o.keys()) {
                val code = KEY.matchEntire(key)?.groupValues?.get(1)?.toIntOrNull() ?: continue
                val c = o.optJSONObject(key) ?: continue
                val press = c.optString("s"); val hold = c.optString("l")
                if (kept(code) || !known(press) || (hold.isNotEmpty() && !known(hold)) || out.size >= 60) continue
                out[code] = Choice(press, if (hold == press) "" else hold)
            }
        } catch (e: Exception) { out.clear() }
        list = out
    }

    companion object {
        private val KEY = Regex("^k(\\d{1,4})$")
        private val ACTION = Regex("^(none|launcher|controlcenter|switcher|sources|search|screensaver|screenoff|sleeptimer|" +
            "app:[A-Za-z0-9._-]{1,200}|source:[A-Z]{2,5}\\d|ha:[a-z_]{1,40}\\.[a-z0-9_]{1,120})$")
        fun known(action: String) = ACTION.matches(action)

        /* Volume, mute and power: also the ones that leave the picture off when it is (KeyService.kt) */
        private val SOUND_POWER = setOf(KeyEvent.KEYCODE_VOLUME_UP, KeyEvent.KEYCODE_VOLUME_DOWN, KeyEvent.KEYCODE_VOLUME_MUTE,
            KeyEvent.KEYCODE_MUTE, KeyEvent.KEYCODE_POWER, KeyEvent.KEYCODE_SLEEP, KeyEvent.KEYCODE_WAKEUP, KeyEvent.KEYCODE_SOFT_SLEEP,
            KeyEvent.KEYCODE_TV_POWER, KeyEvent.KEYCODE_STB_POWER, KeyEvent.KEYCODE_AVR_POWER)
        private val MOVES = setOf(KeyEvent.KEYCODE_HOME, KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_ESCAPE,
            KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_DPAD_CENTER,
            KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER, KeyEvent.KEYCODE_TAB, KeyEvent.KEYCODE_SPACE, KeyEvent.KEYCODE_DEL,
            KeyEvent.KEYCODE_FORWARD_DEL, KeyEvent.KEYCODE_HEADSETHOOK, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE)
        fun soundOrPower(code: Int) = code in SOUND_POWER
        /* Never given away: moving, OK, Back, Home, volume, mute, power, ⏯ (a setting of its own), what is typed with
           (0 to 9 too, and a keyboard's letters) and a game controller's buttons */
        fun kept(code: Int) = code <= 0 || code in SOUND_POWER || code in MOVES ||
            code in KeyEvent.KEYCODE_0..KeyEvent.KEYCODE_POUND || code in KeyEvent.KEYCODE_A..KeyEvent.KEYCODE_PERIOD ||
            code in KeyEvent.KEYCODE_BUTTON_A..KeyEvent.KEYCODE_BUTTON_MODE || code in KeyEvent.KEYCODE_NUMPAD_0..KeyEvent.KEYCODE_NUMPAD_9
    }
}

/* One press of a chosen button. Without a choice for "held" it acts as soon as the key goes down; with one, at the
   release, or after 600 ms when it is still down. later/cancel: the service's own clock. */
class Press(private val later: (Runnable, Long) -> Unit, private val cancel: (Runnable) -> Unit, private val act: (String) -> Unit) {
    private var code = 0
    private var choice: Buttons.Choice? = null
    private val held = Runnable { val c = choice; choice = null; if (c != null) act(c.hold) }

    fun down(key: Int, c: Buttons.Choice) {
        cancel(held)
        code = key
        if (c.hold.isEmpty()) { choice = null; act(c.press); return }
        choice = c
        later(held, HOLD_MS)
    }
    /* canceled: Android took the press back (the app changed under it): nothing is done */
    fun up(key: Int, canceled: Boolean) {
        if (key != code) return
        cancel(held)
        val c = choice
        choice = null; code = 0
        if (c != null && !canceled) act(c.press)
    }

    companion object { const val HOLD_MS = 600L }
}
