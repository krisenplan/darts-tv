package de.krisenplan.dartstv

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.graphics.Color
import android.os.Bundle
import android.text.InputType
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView

/**
 * Darts TV: zeigt die Darts-Seite von Home Assistant im Vollbild und reicht die
 * Tasten der Fire-TV-Fernbedienung an die Seite weiter.
 *
 * Steuerkreuz -> Pfeiltasten, OK -> Enter (macht die WebView selbst)
 * Zurück      -> "Escape" (Aufnahme zurück / Menü schließen)
 * Play/Pause  -> "MediaPlayPause" (nächster Spieler)
 * Menü        -> "ContextMenu" (Spielmenü), lange drücken -> Adresse ändern
 * Zurückspulen -> Seite neu laden; nach mehr als 30 s im Hintergrund lädt die App beim Öffnen von selbst neu
 */
class MainActivity : Activity() {

    private lateinit var web: WebView
    private var menuLongFired = false
    private var pausedAt = 0L
    private val prefs by lazy { getSharedPreferences("dartstv", Context.MODE_PRIVATE) }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        web = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#11151B"))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.useWideViewPort = true
            settings.loadWithOverviewMode = true
            isFocusable = true
            isFocusableInTouchMode = true
            webViewClient = object : WebViewClient() {
                override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                    if (request.isForMainFrame) showAddressDialog("Home Assistant ist unter dieser Adresse nicht erreichbar.")
                }
            }
        }
        setContentView(web)
        hideSystemBars()

        val url = prefs.getString("url", null)
        if (url.isNullOrBlank()) showAddressDialog(null) else web.loadUrl(url)
    }

    override fun onPause() {
        super.onPause()
        pausedAt = System.currentTimeMillis()
    }

    override fun onResume() {
        super.onResume()
        hideSystemBars()
        web.requestFocus()
        if (pausedAt > 0 && System.currentTimeMillis() - pausedAt > 30_000 && !prefs.getString("url", null).isNullOrBlank()) {
            reloadPage()
        }
        pausedAt = 0L
    }

    private fun reloadPage() {
        web.clearCache(false)
        web.reload()
    }

    @Suppress("DEPRECATION")
    private fun hideSystemBars() {
        window.decorView.systemUiVisibility = (View.SYSTEM_UI_FLAG_FULLSCREEN
            or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
            or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION)
    }

    private fun onDartsPage(): Boolean = web.url?.contains("/darts-tv") == true

    private fun sendKey(key: String) {
        web.evaluateJavascript(
            "window.dispatchEvent(new KeyboardEvent('keydown',{key:'$key',bubbles:true}));",
            null
        )
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        val code = event.keyCode
        // Menü lange drücken: Adresse ändern
        if (code == KeyEvent.KEYCODE_MENU) {
            if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) menuLongFired = false
            if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 8 && !menuLongFired) {
                menuLongFired = true
                showAddressDialog(null)
            }
            if (event.action == KeyEvent.ACTION_UP) {
                if (!menuLongFired && onDartsPage()) sendKey("ContextMenu")
                menuLongFired = false
            }
            return true
        }
        if (event.action != KeyEvent.ACTION_DOWN) return super.dispatchKeyEvent(event)
        when (code) {
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_MEDIA_PLAY, KeyEvent.KEYCODE_MEDIA_PAUSE -> {
                if (onDartsPage()) { sendKey("MediaPlayPause"); return true }
            }
            KeyEvent.KEYCODE_MEDIA_REWIND -> {
                reloadPage(); return true
            }
            KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> {
                if (onDartsPage()) { sendKey("MediaPlayPause"); return true }
            }
            KeyEvent.KEYCODE_BACK -> {
                if (event.repeatCount > 0) return true
                if (onDartsPage()) { sendKey("Escape"); return true }
                if (web.canGoBack()) { web.goBack(); return true }
            }
        }
        return super.dispatchKeyEvent(event)
    }

    private fun showAddressDialog(problem: String?) {
        val current = prefs.getString("url", null) ?: "http://192.168.2.X:8123/darts-tv/spiel"
        val pad = (24 * resources.displayMetrics.density).toInt()
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(pad, pad / 2, pad, 0)
        }
        val info = TextView(this).apply {
            text = (problem?.let { "$it\n\n" } ?: "") +
                "Adresse der Darts-Seite in Home Assistant, zum Beispiel http://192.168.2.10:8123/darts-tv/spiel"
        }
        val input = EditText(this).apply {
            setText(current)
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            setSelection(text.length)
        }
        box.addView(info)
        box.addView(input)
        AlertDialog.Builder(this)
            .setTitle("Darts TV einrichten")
            .setView(box)
            .setCancelable(false)
            .setPositiveButton("Speichern") { _, _ ->
                val url = input.text.toString().trim()
                prefs.edit().putString("url", url).apply()
                web.loadUrl(url)
                web.requestFocus()
            }
            .setNegativeButton("Abbrechen") { _, _ ->
                prefs.getString("url", null)?.let { web.loadUrl(it) } ?: finish()
            }
            .show()
    }
}
