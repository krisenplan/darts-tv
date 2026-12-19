package de.krisenplan.dartstv

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.graphics.Color
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Handler
import android.os.Looper
import android.webkit.CookieManager
import java.net.Inet4Address
import android.os.Bundle
import android.speech.tts.TextToSpeech
import android.webkit.JavascriptInterface
import java.util.Locale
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
 * Zurück      -> "Escape" (Hauptmenü / Menü schließen), zweimal schnell: App schließen
 * Ansagen     -> die Seite ruft DartsTV.speak("…") auf, die App spricht es auf Deutsch
 * Updates     -> beim Start und über DartsTV.checkUpdate() aus dem GitHub-Release "latest"
 * Play/Pause  -> "MediaPlayPause" (nächster Spieler)
 * Menü        -> "ContextMenu" (Spielmenü), lange drücken -> Adresse ändern
 * Zurückspulen -> Seite neu laden; nach mehr als 30 s im Hintergrund lädt die App beim Öffnen von selbst neu
 */
class MainActivity : Activity() {

    companion object {
        /** Feste Adresse von Home Assistant im Heimnetz. Ist sie nicht erreichbar, sucht die App selbst. */
        const val DEFAULT_URL = "http://192.168.2.120:8123/darts-tv/spiel"
    }

    private lateinit var web: WebView
    private var menuLongFired = false
    private var pausedAt = 0L
    private val main = Handler(Looper.getMainLooper())
    private var nsd: NsdManager? = null
    private var discovery: NsdManager.DiscoveryListener? = null
    private var searching = false
    private var triedDiscoveryAfterError = false
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var ttsStatus = "Sprachausgabe startet …"
    private var lastBack = 0L
    private val updater by lazy { Updater(this) }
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
                    if (!request.isForMainFrame) return
                    // Adresse nicht erreichbar (z. B. neue IP): erst automatisch suchen, dann fragen
                    if (!triedDiscoveryAfterError) {
                        triedDiscoveryAfterError = true
                        findHomeAssistant(problemIfNotFound = "Home Assistant ist unter der gespeicherten Adresse nicht erreichbar.")
                    } else {
                        showAddressDialog("Home Assistant ist unter dieser Adresse nicht erreichbar.")
                    }
                }

                override fun onPageFinished(view: WebView, url: String?) {
                    if (url != null && url.startsWith("http")) {
                        triedDiscoveryAfterError = false
                        CookieManager.getInstance().flush()
                    }
                }
            }
        }
        tts = TextToSpeech(this) { status ->
            if (status != TextToSpeech.SUCCESS) {
                ttsStatus = "Keine Sprachausgabe auf diesem Gerät (Fehler $status)"
            } else {
                val engine = tts?.defaultEngine ?: "?"
                var lang = "Deutsch"
                var r = tts?.setLanguage(Locale.GERMANY) ?: TextToSpeech.LANG_NOT_SUPPORTED
                if (r < 0) r = tts?.setLanguage(Locale.GERMAN) ?: TextToSpeech.LANG_NOT_SUPPORTED
                if (r < 0) { lang = "Gerätesprache (keine deutsche Stimme)"; r = tts?.setLanguage(Locale.getDefault()) ?: TextToSpeech.LANG_NOT_SUPPORTED }
                ttsReady = r >= 0
                ttsStatus = if (ttsReady) "Sprachausgabe bereit: $lang ($engine)" else "Sprachausgabe: keine Stimme verfügbar ($engine)"
            }
            // Keine Meldung beim Start: die Ansagen laufen über Home Assistant Cloud, die Gerätestimme ist nur Ersatz
        }
        web.addJavascriptInterface(SpeechBridge(), "DartsTV")
        setContentView(web)
        hideSystemBars()

        CookieManager.getInstance().setAcceptCookie(true)
        val url = prefs.getString("url", null)?.takeIf { it.isNotBlank() } ?: DEFAULT_URL
        web.loadUrl(url)

        // Kurz nach dem Start still nach einem App-Update schauen
        main.postDelayed({ updater.check(manual = false) }, 8000)
    }

    override fun onDestroy() {
        updater.release()
        stopDiscovery()
        tts?.shutdown()
        super.onDestroy()
    }

    private fun showStatus(text: String) {
        val html = "<html><body style='margin:0;background:#11151B;color:#E8ECF1;font-family:sans-serif;" +
            "display:flex;align-items:center;justify-content:center;height:100vh;font-size:4vh'>$text</body></html>"
        web.loadDataWithBaseURL(null, html, "text/html", "utf-8", null)
    }

    /** Sucht Home Assistant im Heimnetz (Zeroconf "_home-assistant._tcp") und öffnet die Darts-Seite. */
    private fun findHomeAssistant(problemIfNotFound: String?) {
        if (searching) return
        searching = true
        showStatus("Suche Home Assistant im Netzwerk …")
        val manager = getSystemService(Context.NSD_SERVICE) as NsdManager
        nsd = manager
        var done = false
        fun finish(url: String?) {
            if (done) return
            done = true
            main.post {
                stopDiscovery()
                searching = false
                if (url != null) {
                    prefs.edit().putString("url", url).apply()
                    web.loadUrl(url)
                    web.requestFocus()
                } else {
                    showAddressDialog(problemIfNotFound ?: "Home Assistant wurde im Netzwerk nicht automatisch gefunden.")
                }
            }
        }
        val listener = object : NsdManager.DiscoveryListener {
            override fun onDiscoveryStarted(serviceType: String) {}
            override fun onDiscoveryStopped(serviceType: String) {}
            override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) { finish(null) }
            override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) {}
            override fun onServiceLost(service: NsdServiceInfo) {}
            override fun onServiceFound(service: NsdServiceInfo) {
                @Suppress("DEPRECATION")
                manager.resolveService(service, object : NsdManager.ResolveListener {
                    override fun onResolveFailed(info: NsdServiceInfo, errorCode: Int) {}
                    override fun onServiceResolved(info: NsdServiceInfo) {
                        @Suppress("DEPRECATION")
                        val host = info.host ?: return
                        val ip = if (host is Inet4Address) host.hostAddress else return
                        finish("http://$ip:${info.port}/darts-tv/spiel")
                    }
                })
            }
        }
        discovery = listener
        try {
            manager.discoverServices("_home-assistant._tcp", NsdManager.PROTOCOL_DNS_SD, listener)
        } catch (e: Exception) {
            finish(null)
            return
        }
        main.postDelayed({ finish(null) }, 12_000)
    }

    private fun stopDiscovery() {
        val l = discovery ?: return
        discovery = null
        try { nsd?.stopServiceDiscovery(l) } catch (_: Exception) {}
    }

    override fun onPause() {
        super.onPause()
        pausedAt = System.currentTimeMillis()
    }

    override fun onResume() {
        super.onResume()
        hideSystemBars()
        web.requestFocus()
        if (pausedAt > 0 && System.currentTimeMillis() - pausedAt > 30_000) {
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
                // Zweimal kurz hintereinander Zurück: App schließen
                val now = android.os.SystemClock.uptimeMillis()
                if (now - lastBack < 1500) { finish(); return true }
                lastBack = now
                android.widget.Toast.makeText(this, "Zum Beenden nochmal Zurück drücken", android.widget.Toast.LENGTH_SHORT).show()
                if (onDartsPage()) { sendKey("Escape"); return true }
                if (web.canGoBack()) { web.goBack(); return true }
            }
        }
        return super.dispatchKeyEvent(event)
    }

    private fun showAddressDialog(problem: String?) {
        val current = prefs.getString("url", null) ?: DEFAULT_URL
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
            .setNeutralButton("Automatisch suchen") { _, _ ->
                findHomeAssistant(problemIfNotFound = null)
            }
            .setNegativeButton("Abbrechen") { _, _ ->
                prefs.getString("url", null)?.let { web.loadUrl(it) } ?: finish()
            }
            .show()
    }

    /** Wird von der Darts-Seite aufgerufen: DartsTV.speak("…"), DartsTV.status() */
    inner class SpeechBridge {
        @JavascriptInterface
        fun speak(text: String) {
            main.post { if (ttsReady) tts?.speak(text.take(200), TextToSpeech.QUEUE_FLUSH, null, "dtv") }
        }

        @JavascriptInterface
        fun ready(): Boolean = ttsReady

        @JavascriptInterface
        fun status(): String = ttsStatus

        @JavascriptInterface
        fun appBuild(): Int = updater.installedBuild

        @JavascriptInterface
        fun updateStatus(): String = updater.status

        @JavascriptInterface
        fun checkUpdate() { main.post { updater.check(manual = true) } }
    }
}
