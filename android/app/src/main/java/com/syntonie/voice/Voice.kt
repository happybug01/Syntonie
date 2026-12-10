package com.syntonie.voice

import android.content.Context
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import com.syntonie.net.Net
import com.syntonie.store.Store
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import java.io.File
import java.util.Locale

// Voix de l'animateur : TTS système FR (hors-ligne) / Google Translate TTS (cloud, sans clé) / ElevenLabs (clé)
class Voice(private val ctx: Context) {
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
  private var tts: TextToSpeech? = null
  private var ttsReady = false
  private var media: MediaPlayer? = null
  var onStateChanged: ((Boolean) -> Unit)? = null // true = parle

  fun init() {
    if (Store.engine != "system") return
    try {
      tts = TextToSpeech(ctx) { status ->
        ttsReady = status == TextToSpeech.SUCCESS
        if (ttsReady) {
          val r = tts?.setLanguage(Locale.FRANCE)
          if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) {
            tts?.setLanguage(Locale.FRENCH)
          }
        }
      }
    } catch (e: Exception) { ttsReady = false }
  }

  fun stop() {
    try { tts?.stop() } catch (e: Exception) {}
    try { media?.stop(); media?.release(); media = null } catch (e: Exception) {}
    onStateChanged?.invoke(false)
  }

  fun speak(text: String, onDone: () -> Unit = {}) {
    val engine = Store.engine
    scope.launch {
      onStateChanged?.invoke(true)
      val once = java.util.concurrent.atomic.AtomicBoolean(false)
      fun done() { if (once.compareAndSet(false, true)) { onStateChanged?.invoke(false); onDone() } }
      // watchdog : quoi qu'il arrive on rend la main, la radio ne doit jamais rester bloquée
      scope.launch {
        kotlinx.coroutines.delay(4000 + text.length * 150L)
        done()
      }
      try {
        when (engine) {
          "system" -> speakSystem(text, ::done)
          "gtts" -> speakUrl(Net.gttsUrl(text, "fr"), ::done)
          "eleven" -> {
            val key = Store.elevenKey
            if (key.isBlank()) { speakSystem(text, ::done); return@launch }
            try {
              val bytes = Net.elevenLabsTts(key, "XB0fDUnXU5powFXDhCwa", text) // Charlotte FR
              val f = File(ctx.cacheDir, "voice_${text.hashCode()}.mp3")
              f.writeBytes(bytes)
              speakFile(f, ::done)
            } catch (e: Exception) {
              speakUrl(Net.gttsUrl(text, "fr"), ::done) // repli cloud sans clé
            }
          }
          else -> speakSystem(text, ::done)
        }
      } catch (e: Exception) { done() }
    }
  }

  private fun speakSystem(text: String, onDone: () -> Unit) {
    if (!ttsReady || tts == null) { onDone(); return }
    val id = "u${System.currentTimeMillis()}"
    val finished = java.util.concurrent.atomic.AtomicBoolean(false) // idempotent (watchdog global aussi)
    fun finish() { if (finished.compareAndSet(false, true)) onDone() }
    tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
      override fun onStart(u: String) {}
      override fun onDone(u: String) { if (u == id) finish() }
      override fun onError(u: String) { if (u == id) finish() }
    })
    tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, id)
    // sécurité : rend la main quoi qu'il arrive
    scope.launch {
      kotlinx.coroutines.delay(1000 + text.length * 110L)
      finish() // doublon volontaire : le watchdog global passera de toute façon
    }
  }

  private fun speakUrl(url: String, onDone: () -> Unit) {
    try {
      media?.release()
      media = MediaPlayer().apply {
        setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
        setDataSource(url)
        setOnCompletionListener { onDone() }
        setOnErrorListener { _, _, _ -> onDone(); true }
        prepareAsync()
        setOnPreparedListener { start() }
      }
    } catch (e: Exception) { onDone() }
  }

  private fun speakFile(f: File, onDone: () -> Unit) {
    try {
      media?.release()
      media = MediaPlayer().apply {
        setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
        setDataSource(f.absolutePath)
        setOnCompletionListener { onDone() }
        setOnErrorListener { _, _, _ -> onDone(); true }
        prepare()
        start()
      }
    } catch (e: Exception) { onDone() }
  }

  // jingle 100 % local : petit motif radio en sons système (ToneGenerator)
  fun jingle(radioName: String) {
    if (!Store.jingles) return
    try {
      val tg = android.media.ToneGenerator(android.media.AudioManager.STREAM_MUSIC, 60)
      val notes = intArrayOf(523, 659, 784, 1046)
      val h = android.os.Handler(ctx.mainLooper)
      // startTone est non bloquant : on programme les notes en séquence sinon seule la dernière se joue
      notes.forEachIndexed { i, f -> h.postDelayed({ try { tg.startTone(f, 120) } catch (e: Exception) {} }, (i * 130).toLong()) }
      h.postDelayed({ try { tg.release() } catch (e: Exception) {} }, (notes.size * 130 + 150).toLong())
    } catch (e: Exception) { }
  }

  // ---------- répliques d'antenne (FR) ----------
  fun introLine(radioName: String, animator: String, playlist: String, count: Int): String {
    val lines = listOf(
      "Bienvenue sur $radioName 📻 Ici $animator, ta radio personnelle générée à partir de « $playlist ». $count morceaux analysés, c'est parti !",
      "Salut ! Ici $animator sur $radioName, créée rien que pour toi à partir de « $playlist ». On commence !",
      "$radioName en direct ! Ici $animator — $count morceaux de « $playlist » ont nourri ta radio. Bonne écoute !",
      "Tu écoutes $radioName 📻 Ici $animator. Zéro publicité, que ta musique. C'est parti !"
    )
    return lines.random()
  }
  fun nextLine(artist: String, title: String, radioName: String, animator: String, reason: String?): String {
    val openers = listOf(
      "Et maintenant, $artist avec « $title ».",
      "On enchaîne tout de suite avec $artist — « $title ».",
      "Voilà un morceau qui devrait te plaire : $artist, « $title ».",
      "Maintenant, place à $artist avec « $title ».",
      "Ici $animator, $artist avec « $title » sur $radioName."
    )
    return (openers.random() + (reason?.let { " ${it.replaceFirstChar { c -> c.uppercase() }}." } ?: "") + " Bonne écoute ! 🎧").replace(Regex("\\s+"), " ").trim()
  }
  fun imagingLine(radioName: String, animator: String): String {
    val now = java.util.Calendar.getInstance()
    val time = "${now.get(java.util.Calendar.HOUR_OF_DAY)}h${"%02d".format(now.get(java.util.Calendar.MINUTE))}"
    return listOf(
      "Il est $time. Ici $animator.",
      "Vous écoutez $radioName, la radio qui te ressemble.",
      "Ici, zéro publicité — que ta musique. 🎶",
      "$radioName, en direct de ton téléphone 📻",
      "Restez branchés sur $radioName, la suite arrive."
    ).random()
  }
}
