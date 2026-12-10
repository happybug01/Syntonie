package com.syntonie

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import com.syntonie.databinding.ActivityRadioBinding
import com.syntonie.model.Track
import com.syntonie.net.Net
import com.syntonie.radio.RadioController
import com.syntonie.store.Store
import com.syntonie.ui.ChipAdapter
import com.syntonie.ui.ImageLoader
import com.syntonie.ui.QueueAdapter
import androidx.recyclerview.widget.ItemTouchHelper
import com.google.android.material.snackbar.Snackbar
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

class RadioActivity : AppCompatActivity() {
  private lateinit var b: ActivityRadioBinding
  private lateinit var rc: RadioController
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
  private val handler = Handler(Looper.getMainLooper())
  private val stations = listOf("📻 Auto", "⚡ Énergie", "🌙 Chill", "🎧 Focus", "🔭 Découverte", "❤️ 100% moi")
  private var stationIdx = 0
  private var queueAdapter: QueueAdapter? = null
  private var seeking = false

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    b = ActivityRadioBinding.inflate(layoutInflater)
    setContentView(b.root)

    val platform = intent.getStringExtra("platform") ?: "link"
    val label = intent.getStringExtra("label") ?: "Radio"
    val tracks = Store.seedsFromJson(intent.getStringExtra("seeds") ?: "[]")
    val name = intent.getStringExtra("name")
    val animator = intent.getStringExtra("animator")

    rc = RadioController(this)
    Controller.radio = rc
    rc.voice.init()
    rc.onCurrent = { t, reasons -> runOnUiThread { renderCurrent(t, reasons) } }
    rc.onQueue = { q -> runOnUiThread { renderQueue(q) } }
    rc.onProfile = { p -> runOnUiThread { renderProfile(p) } }
    rc.onError = { msg -> runOnUiThread {
      Snackbar.make(b.root, "⚠️ $msg", Snackbar.LENGTH_LONG)
        .setAction("Réessayer") { rc.retry() }
        .show()
    } }
    Controller.onSleepEnd = { runOnUiThread {
      android.widget.Toast.makeText(this, "😴 Minuterie atteinte — bonne nuit !", android.widget.Toast.LENGTH_LONG).show()
      refreshPlayBtn()
    } }

    b.stationTitle.text = name ?: label
    b.stationSub.text = "animée par ${animator ?: "Léa"} 🎙️ · depuis « $label » · ${tracks.size} morceaux analysés"

    b.btnBack.setOnClickListener { finish() }
    b.btnDj.setOnClickListener { startActivity(Intent(this, SettingsActivity::class.java)) }
    b.btnShare.setOnClickListener { shareRadio() }
    b.btnDownload.setOnClickListener { downloadQueue() }
    b.btnPlay.setOnClickListener { Controller.toggle(); refreshPlayBtn() }
    b.btnSkip.setOnClickListener { rc.voice.stop(); rc.skip(); Widgets.refreshAll(this) }
    b.btnLike.setOnClickListener {
      val liked = rc.like()
      Toast.makeText(this, if (liked) "👍 Aimé !" else "👍 retiré", Toast.LENGTH_SHORT).show()
      Widgets.refreshAll(this)
      scope.launch { com.syntonie.net.Account.pushThrottled(this@RadioActivity) } // synchro compte
    }
    b.btnDislike.setOnClickListener { rc.dislike() }
    b.seek.setOnSeekBarChangeListener(object : android.widget.SeekBar.OnSeekBarChangeListener {
      override fun onProgressChanged(sb: android.widget.SeekBar, p: Int, fromUser: Boolean) {
        if (fromUser) { val d = Controller.durationMs(); if (d > 0) Controller.seekTo(p * d / 1000) }
      }
      override fun onStartTrackingTouch(sb: android.widget.SeekBar) { seeking = true }
      override fun onStopTrackingTouch(sb: android.widget.SeekBar) { seeking = false }
    })

    b.stationChips.layoutManager = LinearLayoutManager(this, RecyclerView.HORIZONTAL, false)
    b.stationChips.adapter = ChipAdapter(stations, { stationIdx }) { i -> stationIdx = i; b.stationChips.adapter?.notifyDataSetChanged() }
    b.queueList.layoutManager = LinearLayoutManager(this)
    queueAdapter = QueueAdapter(mutableListOf()) { i -> rc.playAt(i) }
    b.queueList.adapter = queueAdapter
    // drag vertical = réordonner · swipe latéral = retirer de la file
    ItemTouchHelper(object : ItemTouchHelper.SimpleCallback(ItemTouchHelper.UP or ItemTouchHelper.DOWN, ItemTouchHelper.LEFT or ItemTouchHelper.RIGHT) {
      override fun onMove(rv: RecyclerView, vh: RecyclerView.ViewHolder, target: RecyclerView.ViewHolder): Boolean {
        val from = vh.bindingAdapterPosition; val to = target.bindingAdapterPosition
        if (from < 0 || to < 0) return false
        rc.move(from, to)
        return true
      }
      override fun onSwiped(vh: RecyclerView.ViewHolder, dir: Int) {
        val pos = vh.bindingAdapterPosition
        if (pos < 0) return
        val removed = rc.removeAt(pos)
        if (removed != null) Snackbar.make(b.root, "✕ retiré : ${removed.title}", Snackbar.LENGTH_SHORT)
          .setAction("Annuler") { rc.queue.add(pos.coerceAtMost(rc.queue.size), removed); rc.onQueue(rc.queue.toList()) }
          .show()
      }
      override fun isLongPressDragEnabled() = true
    }).attachToRecyclerView(b.queueList)

    Controller.onPlayState = { playing -> runOnUiThread { refreshPlayBtn() } }

    // tick de progression
    handler.post(object : Runnable {
      override fun run() {
        val d = Controller.durationMs(); val p = Controller.positionMs()
        if (d > 0 && !seeking) {
          b.seek.progress = (p * 1000 / d).toInt().coerceIn(0, 1000)
          b.timeCur.text = fmt(p); b.timeDur.text = fmt(d)
        }
        handler.postDelayed(this, 500)
      }
    })

    rc.start(this, tracks, label, name, animator)
  }

  private fun renderCurrent(t: Track, reasons: List<String>) {
    ImageLoader.load(t.albumArt, b.npArt)
    b.npTitle.text = t.title
    b.npArtist.text = t.artist + (if (t.album.isNotBlank()) " · ${t.album}" else "")
    if (reasons.isNotEmpty()) {
      b.npWhy.visibility = android.view.View.VISIBLE
      b.npWhy.text = "Pourquoi ce morceau : " + reasons.take(3).joinToString(" · ")
    } else b.npWhy.visibility = android.view.View.GONE
    b.seek.progress = 0
    refreshPlayBtn()
    Widgets.refreshAll(this)
  }

  private fun renderQueue(q: List<Track>) {
    queueAdapter?.submit(q.take(8))
  }

  private fun renderProfile(p: com.syntonie.model.Profile) {
    b.profileStats.text = buildString {
      append("${p.count} morceaux analysés\n")
      append("genres : " + (p.seedGenres.take(6).joinToString(", ").ifBlank { "—" }) + "\n")
      append("clusters : " + p.clusters.take(5).joinToString(", ") { "${it.key} ×${it.count}" })
    }
  }

  private fun refreshPlayBtn() {
    b.btnPlay.text = if (Controller.isPlaying()) "⏸" else "▶"
  }

  private fun shareRadio() {
    val lines = rc.seeds.take(80).joinToString("\n") { "${it.artist} - ${it.title}" }
    val text = "📻 Ma radio « ${rc.name} » sur Syntonie (${rc.label}) :\n" + lines.take(500) +
      "\nOuvre ce lien dans l'app Syntonie (Android) ou colle la liste sur https://happybug01.github.io/Syntonie/"
    val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
    startActivity(Intent.createChooser(send, "Partager ma radio"))
  }

  // téléchargement hors-ligne des extraits de la file + morceau en cours
  private fun downloadQueue() {
    val targets = listOfNotNull(rc.current) + rc.queue.take(10)
    if (targets.isEmpty()) return
    Toast.makeText(this, "⬇️ Téléchargement de ${targets.size} extraits pour le hors-ligne…", Toast.LENGTH_SHORT).show()
    scope.launch {
      var ok = 0
      withContext(Dispatchers.IO) {
        for (t in targets) {
          try {
            val url = t.previewUrl.ifBlank { return@withContext }
            if (url.isBlank()) continue
            val f = File(filesDir, "prev/" + t.id.replace(Regex("[^A-Za-z0-9]"), "_") + ".mp3")
            if (f.exists() && f.length() > 1000) { ok++; continue }
            f.parentFile?.mkdirs()
            f.writeBytes(Net.getBytes(url))
            ok++
          } catch (e: Exception) { }
        }
      }
      // marque les morceaux téléchargés (localPath) pour la prochaine lecture
      withContext(Dispatchers.Main) {
        for (t in targets) {
          val f = File(filesDir, "prev/" + t.id.replace(Regex("[^A-Za-z0-9]"), "_") + ".mp3")
          if (f.exists() && f.length() > 1000) t.localPath = f.absolutePath
        }
        Toast.makeText(this@RadioActivity, "💾 $ok extraits en cache hors-ligne", Toast.LENGTH_SHORT).show()
      }
    }
  }

  private fun fmt(ms: Long): String {
    val s = ms / 1000
    return "${s / 60}:${"%02d".format(s % 60)}"
  }

  override fun onDestroy() {
    handler.removeCallbacksAndMessages(null)
    scope.cancel() // plus de fuite de coroutines
    super.onDestroy()
  }

  companion object {
    fun launch(ctx: Context, platform: String, label: String, tracks: List<Track>, name: String?, animator: String?) {
      val i = Intent(ctx, RadioActivity::class.java)
        .putExtra("platform", platform).putExtra("label", label)
        .putExtra("seeds", Store.seedsToJson(tracks))
        .putExtra("name", name).putExtra("animator", animator)
      ctx.startActivity(i)
    }
  }
}
