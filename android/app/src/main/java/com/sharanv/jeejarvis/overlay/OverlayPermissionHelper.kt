package com.sharanv.jeejarvis.overlay

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings

/**
 * Explicit user-consent helper for Android SYSTEM_ALERT_WINDOW floating orb overlay.
 * Never bypasses Android permission controls and handles revocation cleanly.
 */
object OverlayPermissionHelper {
    const val OVERLAY_RATIONALE =
        "JEE JARVIS uses the optional 'Display over other apps' permission ONLY when you enable the floating Universal Command orb. You can turn it off anytime."

    fun hasOverlayPermission(context: Context): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Settings.canDrawOverlays(context)
        } else {
            true
        }
    }

    fun openOverlayPermissionSettings(activity: Activity, requestCode: Int = 4091) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            val intent = Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:${activity.packageName}")
            )
            activity.startActivityForResult(intent, requestCode)
        }
    }

    fun startOverlayIfPermitted(context: Context): Boolean {
        if (!hasOverlayPermission(context)) {
            return false
        }
        val svcIntent = Intent(context, JarvisFloatingOverlayService::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.startForegroundService(svcIntent)
        } else {
            context.startService(svcIntent)
        }
        return true
    }

    fun stopOverlay(context: Context) {
        context.stopService(Intent(context, JarvisFloatingOverlayService::class.java))
    }
}
