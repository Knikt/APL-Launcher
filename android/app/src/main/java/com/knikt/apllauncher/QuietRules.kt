package com.knikt.apllauncher

import java.util.Calendar

/* (2.1) What Quiet Hours does with the volume: launcher/js/quietrules.js says it in full, and the three (with
   overlay/QuietRules.cs) are tried with the same cases. Nothing of Android in here.
   Times are milliseconds since 1970, the hours minutes of the day; volumes are in the device's own steps. */
object QuietRules {
    private const val KNOWN = 1767225600000L                 // 1 January 2026: before it, the device does not have the time yet
    private const val HOUR = 3600000L
    private const val SETTLE = 2000L
    private const val LONGEST = 5000L
    private const val AGAIN_FROM = 700L
    private const val AGAIN = 10000L
    const val LOOK = 600000L

    class Conf(val from: Int, val until: Int, val max: Int, val shift: Int)
    class State(var win: Long = 0, var allowed: Long = 0, var at: Long = 0) {
        var over = 0L; var first = 0L; var said = 0L; var vol = -1
    }
    class Step(var to: Int = -1, var say: String = "", var wait: Long = LOOK, var keep: Boolean = false)

    fun known(t: Long) = t > KNOWN
    private fun moment(t: Long, k: Int, min: Int, shift: Int): Long {
        val d = Calendar.getInstance()
        d.timeInMillis = t + shift * 60000L
        d.set(d.get(Calendar.YEAR), d.get(Calendar.MONTH), d.get(Calendar.DAY_OF_MONTH) + k, min / 60, min % 60, 0)
        d.set(Calendar.MILLISECOND, 0)
        return d.timeInMillis - shift * 60000L
    }
    /* The quiet hours t is in: start and end, or null */
    fun span(c: Conf, t: Long): LongArray? {
        for (k in -1..0) {
            val s = moment(t, k, c.from, c.shift)
            val e = moment(t, if (c.until <= c.from) k + 1 else k, c.until, c.shift)
            if (t in s until e) return longArrayOf(s, e)
        }
        return null
    }
    fun next(c: Conf, t: Long): Long {
        val s = moment(t, 0, c.from, c.shift)
        return if (s > t) s else moment(t, 1, c.from, c.shift)
    }
    fun allowed(st: State, w: LongArray, t: Long) = st.allowed > t && st.allowed <= w[1] + HOUR

    fun step(c: Conf, st: State, t: Long, vol: Int, muted: Boolean): Step {
        val out = Step()
        if (!known(t)) { out.wait = 60000; return out }
        val w = span(c, t)
        if (w == null) { st.over = 0; st.said = 0; out.wait = minOf(LOOK, next(c, t) - t); return out }
        out.wait = minOf(LOOK, w[1] - t)
        if (allowed(st, w, t) || vol < 0 || muted) { st.over = 0; return out }
        if (vol <= c.max) {
            st.over = 0
            if (st.win != w[0]) { st.win = w[0]; st.at = t; out.keep = true }
            return out
        }
        if (st.win != w[0]) {
            st.win = w[0]; st.at = t; st.over = 0
            out.to = c.max; out.say = "start"; out.keep = true
            return out
        }
        if (st.said > 0 && t - st.said >= AGAIN_FROM && t - st.said < AGAIN) {
            st.allowed = w[1]; st.at = t; st.over = 0; st.said = 0
            out.say = "allowed"; out.keep = true
            return out
        }
        if (st.over == 0L) { st.first = t; st.over = t; st.vol = vol } else if (vol != st.vol) { st.over = t; st.vol = vol }
        val left = minOf(SETTLE - (t - st.over), LONGEST - (t - st.first))
        if (left > 0) { out.wait = left; return out }
        st.over = 0
        out.to = c.max; out.say = "over"
        return out
    }
}
