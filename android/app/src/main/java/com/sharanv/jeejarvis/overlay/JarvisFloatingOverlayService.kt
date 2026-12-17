package com.sharanv.jeejarvis.overlay

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.IBinder
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/**
 * Battery-conscious Android Floating Orb + Expandable Mini-Panel for JEE JARVIS.
 * Connects directly to /api/universal-command on the user's JEE JARVIS server.
 * Zero background screen scraping or silent clipboard polling.
 */
class JarvisFloatingOverlayService : Service() {
    companion object {
        private const val CHANNEL_ID = "jee_jarvis_overlay_channel"
        private const val NOTIFICATION_ID = 7701
        private const val DEFAULT_API_BASE = "https://jeejarvis.edgms.workers.dev"
    }

    private var windowManager: WindowManager? = null
    private var orbView: View? = null
    private var panelView: LinearLayout? = null
    private var isPanelOpen = false

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        if (!OverlayPermissionHelper.hasOverlayPermission(this)) {
            stopSelf()
            return
        }
        startAsForeground()
        attachFloatingOrb()
    }

    override fun onDestroy() {
        orbView?.let { runCatching { windowManager?.removeView(it) } }
        panelView?.let { runCatching { windowManager?.removeView(it) } }
        orbView = null
        panelView = null
        super.onDestroy()
    }

    private fun startAsForeground() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "JEE JARVIS Everywhere Orb",
                NotificationManager.IMPORTANCE_LOW
            )
            val nm = getSystemService(NotificationManager::class.java)
            nm?.createNotificationChannel(channel)
            val notif = Notification.Builder(this, CHANNEL_ID)
                .setContentTitle("JEE JARVIS Floating Assistant")
                .setContentText("Tap orb for Universal Command or stop anytime.")
                .setSmallIcon(android.R.drawable.ic_btn_speak_now)
                .setOngoing(true)
                .build()
            startForeground(NOTIFICATION_ID, notif)
        }
    }

    private fun overlayLayoutType(): Int {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }
    }

    private fun attachFloatingOrb() {
        windowManager = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        val prefs = getSharedPreferences("jee_jarvis_overlay", MODE_PRIVATE)

        val orbBtn = TextView(this).apply {
            text = "JJ"
            textSize = 15f
            gravity = Gravity.CENTER
            setTextColor(Color.WHITE)
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(Color.parseColor("#0284C7"))
                setStroke(4, Color.parseColor("#22D3EE"))
            }
        }

        val params = WindowManager.LayoutParams(
            136,
            136,
            overlayLayoutType(),
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = prefs.getInt("orb_x", 48)
            y = prefs.getInt("orb_y", 320)
        }

        var initialX = 0
        var initialY = 0
        var touchX = 0f
        var touchY = 0f
        var moved = false

        orbBtn.setOnTouchListener { _, event ->
            when (event.action) {
                MotionEvent.ACTION_DOWN -> {
                    initialX = params.x
                    initialY = params.y
                    touchX = event.rawX
                    touchY = event.rawY
                    moved = false
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = (event.rawX - touchX).toInt()
                    val dy = (event.rawY - touchY).toInt()
                    if (kotlin.math.abs(dx) > 10 || kotlin.math.abs(dy) > 10) moved = true
                    params.x = (initialX + dx).coerceAtLeast(0)
                    params.y = (initialY + dy).coerceAtLeast(0)
                    windowManager?.updateViewLayout(orbBtn, params)
                    true
                }
                MotionEvent.ACTION_UP -> {
                    prefs.edit().putInt("orb_x", params.x).putInt("orb_y", params.y).apply()
                    if (!moved) toggleCommandSheet()
                    true
                }
                else -> false
            }
        }

        orbView = orbBtn
        windowManager?.addView(orbBtn, params)
    }

    private fun toggleCommandSheet() {
        if (isPanelOpen && panelView != null) {
            runCatching { windowManager?.removeView(panelView) }
            panelView = null
            isPanelOpen = false
            return
        }

        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(28, 24, 28, 24)
            setBackgroundColor(Color.parseColor("#EE091326"))
        }

        val statusLabel = TextView(this).apply {
            text = "JEE JARVIS Universal Command"
            setTextColor(Color.parseColor("#67E8F9"))
            textSize = 14f
        }
        val input = EditText(this).apply {
            hint = "Ask anything or type 'Continue my previous project'"
            setTextColor(Color.WHITE)
            setHintTextColor(Color.parseColor("#94A3B8"))
        }
        val resultView = TextView(this).apply {
            text = "Ready."
            setTextColor(Color.parseColor("#E2E8F0"))
            textSize = 13f
        }

        val actionsRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        val sendBtn = Button(this).apply {
            text = "Run"
            setOnClickListener {
                val cmd = input.text.toString().trim()
                if (cmd.isNotEmpty()) {
                    resultView.text = "Running..."
                    executeUniversalCommandAsync(cmd) { reply ->
                        resultView.post { resultView.text = reply }
                    }
                }
            }
        }
        val pasteBtn = Button(this).apply {
            text = "Clipboard"
            setOnClickListener {
                val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                val clip = cm.primaryClip?.getItemAt(0)?.coerceToText(this@JarvisFloatingOverlayService)?.toString()
                if (!clip.isNullOrBlank()) input.setText(clip)
            }
        }
        val closeBtn = Button(this).apply {
            text = "Hide"
            setOnClickListener { toggleCommandSheet() }
        }

        actionsRow.addView(sendBtn)
        actionsRow.addView(pasteBtn)
        actionsRow.addView(closeBtn)

        container.addView(statusLabel)
        container.addView(input)
        container.addView(actionsRow)
        container.addView(resultView)

        val sheetParams = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            overlayLayoutType(),
            WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.BOTTOM
        }

        panelView = container
        isPanelOpen = true
        windowManager?.addView(container, sheetParams)
    }

    private fun executeUniversalCommandAsync(command: String, onDone: (String) -> Unit) {
        thread(start = true) {
            try {
                val url = URL("$DEFAULT_API_BASE/api/universal-command")
                val conn = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 8000
                    readTimeout = 15000
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json")
                }
                val body = JSONObject().apply {
                    put("command", command)
                    put("sessionId", "android_overlay")
                }.toString()
                OutputStreamWriter(conn.outputStream).use { it.write(body) }
                val raw = conn.inputStream.bufferedReader().readText()
                val json = JSONObject(raw)
                onDone(json.optString("summary", "Completed."))
            } catch (e: Exception) {
                onDone("Unable to reach server: ${e.message ?: "Network error"}")
            }
        }
    }
}
