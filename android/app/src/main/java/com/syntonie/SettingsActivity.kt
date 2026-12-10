package com.syntonie

import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.view.View
import android.widget.ArrayAdapter
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import com.syntonie.databinding.ActivitySettingsBinding
import com.syntonie.store.Store
import com.syntonie.update.UpdateInfo
import com.syntonie.update.Updater
import com.syntonie.voice.Voice
import kotlinx.coroutines.launch

class SettingsActivity : AppCompatActivity() {
  private lateinit var b: ActivitySettingsBinding
  private lateinit var voice: Voice
  private var latest: UpdateInfo? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    b = ActivitySettingsBinding.inflate(layoutInflater)
    setContentView(b.root)
    voice = Voice(this)
    voice.init()

    refreshVersionLabel()
    b.btnCheckUpdate.setOnClickListener { checkUpdate(auto = false) }
    b.btnDownloadUpdate.setOnClickListener { startDownload() }
    // check auto au plus une fois par semaine (économie réseau), manuel toujours possible
    if (System.currentTimeMillis() - Store.lastAutoUpdateCheck > 7L * 24 * 3600 * 1000) {
      Store.lastAutoUpdateCheck = System.currentTimeMillis()
      checkUpdate(auto = true)
    } else {
      b.updateStatus.text = "Dernière vérification des mises à jour : ${java.text.SimpleDateFormat("dd/MM/yyyy", java.util.Locale.FRANCE).format(java.util.Date(Store.lastAutoUpdateCheck))} — bouton ci-dessus pour revérifier."
    }

    when (Store.engine) {
      "gtts" -> b.engGtts.isChecked = true
      "eleven" -> b.engEleven.isChecked = true
      else -> b.engSystem.isChecked = true
    }
    b.elevenKey.setText(Store.elevenKey)
    b.jinglesCheck.isChecked = Store.jingles
    b.djEnabled.isChecked = Store.djEnabled
    b.freqSpinner.adapter = ArrayAdapter(this, android.R.layout.simple_spinner_dropdown_item,
      listOf("Chaque morceau", "1 sur 2", "1 sur 3"))
    b.freqSpinner.setSelection((Store.freq - 1).coerceIn(0, 2))

    // minuterie de sommeil
    b.sleepSpinner.adapter = ArrayAdapter(this, android.R.layout.simple_spinner_dropdown_item,
      listOf("😴 Minuterie off", "😴 15 min", "😴 30 min", "😴 45 min", "😴 1 h"))
    val cur = Store.sleepUntil
    b.sleepSpinner.setSelection(
      if (cur <= 0) 0 else listOf(15, 30, 45, 60).indexOf(((cur - System.currentTimeMillis()) / 60000).toInt().coerceIn(15, 60)).let { if (it < 0) 0 else it + 1 })
    refreshSleepLabel()
    b.sleepSpinner.onItemSelectedListener = object : android.widget.AdapterView.OnItemSelectedListener {
      override fun onItemSelected(p: android.widget.AdapterView<*>?, v: android.view.View?, pos: Int, id: Long) {
        val mins = listOf(0, 15, 30, 45, 60)[pos]
        Store.sleepUntil = if (mins == 0) 0 else System.currentTimeMillis() + mins * 60000L
        refreshSleepLabel()
      }
      override fun onNothingSelected(p: android.widget.AdapterView<*>?) {}
    }

    b.btnSave.setOnClickListener {
      Store.engine = when (b.engineGroup.checkedRadioButtonId) {
        R.id.engGtts -> "gtts"
        R.id.engEleven -> "eleven"
        else -> "system"
      }
      Store.elevenKey = b.elevenKey.text.toString().trim()
      Store.jingles = b.jinglesCheck.isChecked
      Store.djEnabled = b.djEnabled.isChecked
      Store.freq = b.freqSpinner.selectedItemPosition + 1
      voice.init()
      refreshSleepLabel()
      b.setStatus.text = "Enregistré ✔"
      Toast.makeText(this, "Réglages enregistrés ✔", Toast.LENGTH_SHORT).show()
    }
    b.btnTest.setOnClickListener {
      b.setStatus.text = "🔊 Test de la voix…"
      voice.speak("Bonjour ! Vous écoutez ta radio personnelle. Ici, zéro publicité — que de la musique !") {
        runOnUiThread { b.setStatus.text = "Voix OK ✔" }
      }
    }
  }

  // ---------- système de mise à jour ----------

  private fun refreshVersionLabel() {
    val sdkNote = if (Build.VERSION.SDK_INT >= 28) "Android ${Build.VERSION.RELEASE} ✔ (Android 9+ requis)" else "Android ${Build.VERSION.RELEASE}"
    b.updateVersion.text = "Version actuelle : ${Updater.currentVersionName(this)} (code ${Updater.currentVersionCode(this)}) · $sdkNote"
  }

  private fun checkUpdate(auto: Boolean) {
    b.updateStatus.text = "🔎 Vérification des mises à jour…"
    b.btnCheckUpdate.isEnabled = false
    b.btnDownloadUpdate.visibility = View.GONE
    lifecycleScope.launch {
      val info = Updater.fetchLatest()
      b.btnCheckUpdate.isEnabled = true
      if (info == null) {
        b.updateStatus.text = "⚠️ Serveur de mises à jour injoignable (réessaie plus tard)."
        return@launch
      }
      latest = info
      if (!Updater.isNewer(this@SettingsActivity, info)) {
        b.updateStatus.text = "✅ Tu as la dernière version (v${info.versionName})."
      } else {
        val sizeTxt = if (info.size > 0) String.format("%.1f Mo", info.size / 1_048_576.0) else "taille inconnue"
        b.updateStatus.text = "🎉 Nouvelle version disponible : v${info.versionName} ($sizeTxt) — Android 9 minimum requis."
        b.btnDownloadUpdate.visibility = View.VISIBLE
        b.btnDownloadUpdate.text = "⬇ Télécharger et installer v${info.versionName} ($sizeTxt)"
      }
    }
  }

  private fun refreshSleepLabel() {
    val until = Store.sleepUntil
    b.sleepStatus.text = if (until <= 0) "La lecture ne s'arrêtera pas toute seule."
      else "😴 Arrêt automatique à ${java.text.SimpleDateFormat("HH:mm", java.util.Locale.FRANCE).format(java.util.Date(until))} (dans ${((until - System.currentTimeMillis()) / 60000)} min)"
  }

  private fun fmtMo(bytes: Long): String =
    if (bytes >= 1_048_576) String.format("%.1f Mo", bytes / 1_048_576.0) else "${bytes / 1024} Ko"

  private fun startDownload() {
    val info = latest ?: return
    b.btnDownloadUpdate.isEnabled = false
    b.btnCheckUpdate.isEnabled = false
    b.updateProgress.visibility = View.VISIBLE
    b.updateProgressText.visibility = View.VISIBLE
    b.updateStatus.text = "⬇ Téléchargement de v${info.versionName}…"
    lifecycleScope.launch {
      try {
        val file = Updater.download(this@SettingsActivity, info) { p ->
          runOnUiThread {
            b.updateProgress.progress = p.percent
            b.updateProgressText.text = buildString {
              append("${p.percent} % — ${fmtMo(p.downloaded)} / ${fmtMo(p.total)}")
              if (p.mbPerSec > 0) append(String.format(" — %.1f Mo/s", p.mbPerSec))
              append(" — reste ${fmtMo(p.remaining)}")
            }
          }
        }
        b.updateProgress.progress = 100
        b.updateStatus.text = "🔍 Fichier vérifié (SHA-256 ✔) — lancement de l'installation…"
        b.updateProgressText.text = "Vérification OK · ${fmtMo(file.length())} prêts"
        Updater.install(this@SettingsActivity, file)
        b.updateStatus.text = "📲 Confirme l'installation dans la fenêtre système Android… L'ancienne version sera nettoyée automatiquement."
        b.updateProgressText.text = "En attente de confirmation…"
      } catch (e: Exception) {
        b.updateStatus.text = "❌ ${e.message}"
        b.updateProgress.visibility = View.GONE
        b.updateProgressText.visibility = View.GONE
        b.btnDownloadUpdate.isEnabled = true
        b.btnCheckUpdate.isEnabled = true
        // permission « installer des applis inconnues » non accordée -> on ouvre la page système directement
        if (e.message?.contains("inconnues", ignoreCase = true) == true || e is SecurityException) {
          try {
            val si = Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
              android.net.Uri.parse("package:$packageName"))
            si.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            startActivity(si)
            b.updateStatus.text = "❌ Autorise « Installer des applications inconnues » pour Syntonie dans la fenêtre qui s'ouvre, puis reviens et réessaie."
          } catch (_: Exception) {}
        }
      }
    }
  }
}
