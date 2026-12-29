package com.knikt.apllauncher

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log

/* adb shell am broadcast -a com.knikt.apllauncher.SET_KEYS -n com.knikt.apllauncher/.KeysReceiver --es tmdb <key> …
   Only the shell (adb) and the system may send it: the manifest asks the sender for WRITE_SECURE_SETTINGS, which
   ordinary apps can't have. The launcher reloads its page when it is open, so the Top Shelf uses them at once. */
class KeysReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        if (intent.action != ACTION) return
        var n = 0
        for (name in Keys.NAMES) {
            val v = intent.getStringExtra(name) ?: continue
            if (Keys.set(ctx, name, v)) n++ else Log.w(Web.TAG, "keys: $name refused")
        }
        Log.i(Web.TAG, "keys: $n saved")
        resultCode = if (n > 0) 1 else 0
        resultData = "saved $n"
        if (n > 0) MainActivity.current?.let { a -> Web.onMain { a.reloadPage() } }
    }

    companion object { const val ACTION = "com.knikt.apllauncher.SET_KEYS" }
}
