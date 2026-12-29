package com.knikt.apllauncher

import android.content.Context
import android.net.Uri
import android.os.Build
import android.util.Log
import org.json.JSONObject

/* APL TV on the same device (2.0, docs/apl-tv-link.md): what it writes for the launcher, read through its
   ShelfProvider, which answers APL Launcher only (package and signing certificate). Asked away from the page:
   Android may have to start APL TV's process for the answer. */
object AplTv {
    /* Its provider: APL TV of GitHub, or of a store (Variant.kt) */
    fun base(c: Context) = "content://" + Variant.aplTv(c) + ".shelf"
    private const val LINK_MAX = 24000
    private const val FOUND_MAX = 90000
    private val DO = Regex("^(playpause|play|pause|sleep:\\d{1,15})$")

    /* link: what plays, the alerts, the shared profiles, or find: the lines that have these words. "" without APL TV
       or with an older one, which knows neither. The answer comes as the event "appSaid" { n, text }. */
    fun ask(c: Context, part: String, q: String, n: Int, answer: (String) -> Unit): Boolean {
        if (part != "link" && part != "find" || q.length > 80) return false
        Thread {
            val text = if (part == "link") link(c) else read(c, Uri.parse(base(c) + "/find").buildUpon().appendQueryParameter("q", q).build(), FOUND_MAX)
            answer(JSONObject().put("n", n).put("text", text).toString())
        }.start()
        return true
    }

    /* A word to APL TV without opening it. Nothing happens when it is not running. */
    fun say(c: Context, what: String): Boolean {
        if (!DO.matches(what)) return false
        Thread { try { c.contentResolver.call(Uri.parse(base(c)), "do", what, null) } catch (e: Exception) { Log.w(Web.TAG, "APL TV: $e") } }.start()
        return true
    }

    /* The sleep timer is one with APL TV's: chosen there after the one that is about to end here, that one counts.
       Null: nothing newer there, or this same one, which it heard of later. 0: turned off there. */
    fun newerSleep(c: Context, set: Long, at: Long): Long? = try {
        val o = JSONObject(link(c))
        val there = o.optLong("sleepAt")
        if (o.optLong("sleepSet") > set + 1000 && kotlin.math.abs(there - at) > 90000) there else null
    } catch (e: Exception) { null }

    private fun link(c: Context) = read(c, Uri.parse(base(c) + "/link"), LINK_MAX)

    private fun read(c: Context, uri: Uri, max: Int): String {
        if (Build.VERSION.SDK_INT < 19) return ""
        return try {
            c.contentResolver.query(uri, null, null, null, null)?.use { rows ->
                val out = StringBuilder()
                while (rows.moveToNext()) {
                    val l = rows.getString(0) ?: continue
                    if (out.length + l.length > max) break
                    if (out.isNotEmpty()) out.append('\n')
                    out.append(l)
                }
                out.toString()
            } ?: ""
        } catch (e: Exception) { Log.w(Web.TAG, "APL TV: $e"); "" }
    }
}
