package com.knikt.apllauncher

import android.content.Context
import android.content.Intent
import android.media.tv.TvContract
import android.media.tv.TvInputInfo
import android.media.tv.TvInputManager
import org.json.JSONArray
import org.json.JSONObject

/* The TV's HDMI ports (Google TV and Android TV televisions; a box has none): their list for Sources, and what opens
   one. Used by the page (Bridge.kt), by a button of the remote (HomeButton.kt) and at power-on (MainActivity.kt). */
object Inputs {
    class Port(val id: String, val number: Int, val label: String)

    fun ports(ctx: Context): List<Port> {
        val tm = ctx.getSystemService(Context.TV_INPUT_SERVICE) as? TvInputManager
        // Inputs hidden in Android's Inputs settings stay hidden here too
        val all = tm?.tvInputList.orEmpty().filter { it.type == TvInputInfo.TYPE_HDMI && it.isPassthroughInput && !hidden(ctx, it) }
        val ports = all.filter { it.parentId == null }
        val taken = HashSet<Int>()
        val named = ports.map { p ->
            val n = portNumber(text { p.loadLabel(ctx) }) ?: portNumber(p.id)
            if (n != null && taken.add(n)) n else null          // two ports named alike: the second one is counted below
        }
        return ports.mapIndexed { i, p ->
            var n = named[i]
            if (n == null) { n = i + 1; while (!taken.add(n)) n++ }
            val own = text { p.loadCustomLabel(ctx) }
            val cec = all.firstOrNull { it.parentId == p.id }?.let { d -> text { d.loadCustomLabel(ctx) }.ifEmpty { text { d.loadLabel(ctx) } } } ?: ""
            Port(p.id, n, own.ifEmpty { cec }.ifEmpty { text { p.loadLabel(ctx) } })
        }
    }
    fun json(ctx: Context): String {
        val out = JSONArray()
        ports(ctx).forEach { out.put(JSONObject().put("id", it.id).put("number", it.number).put("label", it.label)) }
        return out.toString()
    }

    /* What Android opens for this input, none when it isn't one of the TV's. Android finds the TV app from the
       address's type (TvProvider's): a TV that doesn't give it, the type written out. */
    fun intents(ctx: Context, id: String): List<Intent> {
        val input = (ctx.getSystemService(Context.TV_INPUT_SERVICE) as? TvInputManager)?.getTvInputInfo(id)
        if (input == null || !input.isPassthroughInput) return emptyList()
        val uri = TvContract.buildChannelUriForPassthroughInput(id)
        return listOf(Intent(Intent.ACTION_VIEW, uri), Intent(Intent.ACTION_VIEW).setDataAndType(uri, TYPE)).map { it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
    }
    /* "HDMI2", or "source:14:HDMI 2" as the launcher keeps it for power-on (Samsung's number: 12 + the port's) */
    fun intentsFor(ctx: Context, name: String): List<Intent> = try {
        val n = Regex("^source:1([3-9]):").find(name)?.groupValues?.get(1)?.toInt()?.minus(2) ?: Regex("^HDMI([1-9])$").find(name)?.groupValues?.get(1)?.toInt()
        ports(ctx).firstOrNull { it.number == n }?.let { intents(ctx, it.id) } ?: emptyList()
    } catch (e: Exception) { emptyList() }

    const val TYPE = TvContract.Channels.CONTENT_ITEM_TYPE

    /* "HDMI 3", "HDMI3 (eARC)", or a service named so (…/.Hdmi2InputService/HW5); one digit only, so that an id like
       "HDMI100004" doesn't read as port 1 */
    private fun portNumber(s: String): Int? = Regex("(?i)hdmi[\\s_-]*(\\d)(?!\\d)").find(s)?.groupValues?.get(1)?.toIntOrNull()?.takeIf { it > 0 }
    private fun text(f: () -> CharSequence?): String = try { f()?.toString()?.trim() ?: "" } catch (e: Exception) { "" }
    // Android 12+ lets an app read only some of Android's settings: if the hidden list is refused, the input is shown
    private fun hidden(ctx: Context, i: TvInputInfo): Boolean = try { i.isHidden(ctx) } catch (e: Exception) { false }
}
