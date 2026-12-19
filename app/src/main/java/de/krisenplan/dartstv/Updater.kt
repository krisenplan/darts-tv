package de.krisenplan.dartstv

import android.app.Activity
import android.app.AlertDialog
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.widget.Toast
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * Holt neue Versionen der App aus dem öffentlichen GitHub-Release "latest" von krisenplan/darts-tv.
 * Der Build steht im Release-Titel ("Darts TV (Build 30)") und entspricht dem versionCode der App.
 * Installiert wird über den PackageInstaller; Android fragt dabei immer einmal nach.
 */
class Updater(private val activity: Activity) {

    companion object {
        const val RELEASE_API = "https://api.github.com/repos/krisenplan/darts-tv/releases/tags/latest"
        private const val ACTION = "de.krisenplan.dartstv.UPDATE_STATUS"
    }

    private val main = Handler(Looper.getMainLooper())
    private var busy = false
    private var skippedBuild = -1
    var status = "Noch nicht geprüft"
        private set

    val installedBuild: Int
        get() = try {
            val info = activity.packageManager.getPackageInfo(activity.packageName, 0)
            if (Build.VERSION.SDK_INT >= 28) info.longVersionCode.toInt() else @Suppress("DEPRECATION") info.versionCode
        } catch (e: Exception) { 0 }

    /** Sucht nach einem Update. manual = vom Nutzer angestoßen: dann gibt es auch eine Meldung, wenn alles aktuell ist. */
    fun check(manual: Boolean) {
        if (busy) return
        busy = true
        status = "Suche Update …"
        Thread {
            try {
                val json = JSONObject(httpGet(RELEASE_API))
                val build = Regex("Build (\\d+)").find(json.optString("name"))?.groupValues?.get(1)?.toInt() ?: 0
                val assets = json.optJSONArray("assets")
                var apk: String? = null
                for (i in 0 until (assets?.length() ?: 0)) {
                    val a = assets!!.getJSONObject(i)
                    if (a.optString("name").endsWith(".apk")) apk = a.optString("browser_download_url")
                }
                val mine = installedBuild
                main.post {
                    busy = false
                    when {
                        apk == null || build == 0 -> {
                            status = "Kein Update gefunden"
                            if (manual) toast("Kein Update gefunden.")
                        }
                        build <= mine -> {
                            status = "Aktuell (Build $mine)"
                            if (manual) toast("Darts TV ist aktuell (Build $mine).")
                        }
                        !manual && build == skippedBuild -> status = "Build $build verfügbar"
                        else -> {
                            status = "Build $build verfügbar"
                            ask(build, mine, apk)
                        }
                    }
                }
            } catch (e: Exception) {
                main.post {
                    busy = false
                    status = "Update-Prüfung fehlgeschlagen: ${e.message}"
                    if (manual) toast("Update-Prüfung fehlgeschlagen: ${e.message}")
                }
            }
        }.start()
    }

    private fun ask(build: Int, mine: Int, apk: String) {
        AlertDialog.Builder(activity)
            .setTitle("Update für Darts TV")
            .setMessage("Build $build ist verfügbar, installiert ist Build $mine.\n\nJetzt herunterladen und installieren? Einstellungen und Anmeldung bleiben erhalten.")
            .setPositiveButton("Installieren") { _, _ -> download(apk, build) }
            .setNegativeButton("Später") { _, _ -> skippedBuild = build }
            .show()
    }

    private fun download(url: String, build: Int) {
        if (Build.VERSION.SDK_INT >= 26 && !activity.packageManager.canRequestPackageInstalls()) {
            AlertDialog.Builder(activity)
                .setTitle("Einmalig erlauben")
                .setMessage("Damit Darts TV sich selbst aktualisieren kann, erlaube im nächsten Fenster „Apps aus unbekannten Quellen installieren“ für Darts TV. Danach hier noch einmal auf Update gehen.")
                .setPositiveButton("Weiter") { _, _ ->
                    try {
                        activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + activity.packageName)))
                    } catch (e: Exception) {
                        toast("Bitte unter Einstellungen → Mein Fire TV → Entwickleroptionen → Apps unbekannter Herkunft Darts TV erlauben.")
                    }
                }
                .setNegativeButton("Abbrechen", null)
                .show()
            return
        }
        busy = true
        status = "Lade Build $build …"
        toast("Lade Update (Build $build) …")
        Thread {
            try {
                val installer = activity.packageManager.packageInstaller
                val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
                val sessionId = installer.createSession(params)
                installer.openSession(sessionId).use { session ->
                    openStream(url).use { input ->
                        session.openWrite("darts-tv.apk", 0, -1).use { out ->
                            input.copyTo(out, 64 * 1024)
                            session.fsync(out)
                        }
                    }
                    registerReceiver()
                    val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
                    val pi = PendingIntent.getBroadcast(activity, sessionId, Intent(ACTION).setPackage(activity.packageName), flags)
                    session.commit(pi.intentSender)
                }
                main.post { busy = false; status = "Installation läuft …" }
            } catch (e: Exception) {
                main.post {
                    busy = false
                    status = "Update fehlgeschlagen: ${e.message}"
                    toast("Update fehlgeschlagen: ${e.message}")
                }
            }
        }.start()
    }

    private var receiver: BroadcastReceiver? = null

    private fun registerReceiver() {
        if (receiver != null) return
        val r = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
                    PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                        @Suppress("DEPRECATION")
                        val confirm = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
                        if (confirm != null) activity.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    }
                    PackageInstaller.STATUS_SUCCESS -> status = "Update installiert"
                    else -> {
                        val msg = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "unbekannter Fehler"
                        status = "Update nicht installiert: $msg"
                        toast("Update nicht installiert: $msg")
                    }
                }
            }
        }
        receiver = r
        val filter = IntentFilter(ACTION)
        if (Build.VERSION.SDK_INT >= 33) activity.registerReceiver(r, filter, Context.RECEIVER_NOT_EXPORTED)
        else activity.registerReceiver(r, filter)
    }

    fun release() {
        receiver?.let { try { activity.unregisterReceiver(it) } catch (e: Exception) { /* egal */ } }
        receiver = null
    }

    private fun toast(text: String) = Toast.makeText(activity, text, Toast.LENGTH_LONG).show()

    private fun openStream(url: String): java.io.InputStream {
        var target = url
        repeat(5) {
            val c = URL(target).openConnection() as HttpURLConnection
            c.instanceFollowRedirects = false
            c.connectTimeout = 15000
            c.readTimeout = 30000
            c.setRequestProperty("User-Agent", "DartsTV")
            val code = c.responseCode
            if (code in 300..399) { target = c.getHeaderField("Location") ?: throw Exception("Weiterleitung ohne Ziel"); c.disconnect(); return@repeat }
            if (code != 200) throw Exception("HTTP $code")
            return c.inputStream
        }
        throw Exception("Zu viele Weiterleitungen")
    }

    private fun httpGet(url: String): String = openStream(url).bufferedReader().use { it.readText() }
}
