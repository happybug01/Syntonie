package com.syntonie.radio

import android.content.Context
import com.syntonie.Controller
import com.syntonie.Widgets
import com.syntonie.NowPlayingWidget
import com.syntonie.PlayerService
import com.syntonie.model.Profile
import com.syntonie.model.Track
import com.syntonie.net.Net
import com.syntonie.store.Store
import com.syntonie.voice.Voice
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

// État d'une radio en cours : file, morceau courant, moteur de découverte.
class RadioController(val ctx: Context) {
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
  val voice = Voice(ctx)

  var seeds: List<Track> = emptyList()
  var profile: Profile = RadioEngine.buildProfile(emptyList())
  var label: String = ""
  var name: String = "Radio Perso"
  var animator: String = "Léa"
  var queue: MutableList<Track> = mutableListOf()
  var current: Track? = null
  var previous: Track? = null
  var reasons: List<String> = emptyList()
  var djCounter = 0
  var first = true
  private val recentArtists = mutableListOf<String>()
  private var filling = false

  var onCurrent: (Track, List<String>) -> Unit = { _, _ -> }
  var onQueue: (List<Track>) -> Unit = {}
  var onProfile: (Profile) -> Unit = {}
  var onError: (String) -> Unit = {} // ex. réseau perdu -> l'UI affiche une bannière avec "Réessayer"

  fun start(ctx2: Context, tracks: List<Track>, label: String, name: String? = null, animator: String? = null) {
    seeds = tracks
    this.label = label
    profile = RadioEngine.buildProfile(tracks)
    val id = RadioEngine.generateIdentity(label, profile)
    this.name = name ?: id.first
    this.animator = animator ?: id.second
    Controller.radioName = this.name
    Controller.animator = this.animator
    queue = mutableListOf()
    current = null; previous = null; djCounter = 0; first = true
    recentArtists.clear()
    onProfile(profile)
    scope.launch { fill(); next() }
  }

  private suspend fun fill() {
    if (filling) return
    filling = true
    try {
      while (queue.size < 6) {
        val exclude = (Store.history(ctx).toMutableSet() + queue.map { it.id } + listOfNotNull(current?.id))
        val cands = withContext(Dispatchers.IO) { RadioEngine.discover(profile, exclude) }
        if (cands.isEmpty()) break
        val pool = cands.map { t ->
          val (s, r) = RadioEngine.scoreTrack(t, profile, emptyMap(), emptyMap(), Store.history(ctx), current ?: previous, recentArtists)
          Triple(t, s, r)
        }.toMutableList()
        for (t in seeds) {
          if (exclude.contains(t.id) || pool.any { it.first.id == t.id }) continue
          val (s, r) = RadioEngine.scoreTrack(t, profile, emptyMap(), emptyMap(), Store.history(ctx), current ?: previous, recentArtists)
          pool.add(Triple(t, s + 2, listOf("dans ta playlist") + r))
        }
        if (pool.isEmpty()) break
        pool.sortByDescending { it.second }
        // sélection diversifiée par cluster puis chaîne gloutonne (blocs de 3-5)
        val byCluster = pool.groupBy { RadioEngine.assignCluster(it.first, profile) }
        val selected = mutableListOf<Triple<Track, Double, List<String>>>()
        var idx = 0
        while (selected.size < 16 && byCluster.values.any { it.size > idx }) {
          byCluster.values.forEach { q -> if (q.size > idx) selected.add(q[idx]) }
          idx++
        }
        val rest = selected.toMutableList()
        val path = mutableListOf<Triple<Track, Double, List<String>>>()
        val blockSize = 3 + (0..2).random()
        var streak = 0
        var cursor = current ?: previous
        var cursorCluster = cursor?.let { RadioEngine.assignCluster(it, profile) }
        while (rest.isNotEmpty() && path.size < 10) {
          val forceSwitch = streak >= blockSize
          val hasAlt = rest.any { RadioEngine.assignCluster(it.first, profile) != cursorCluster }
          var bi = 0; var bs = Double.NEGATIVE_INFINITY
          for (i in rest.indices) {
            val cl = RadioEngine.assignCluster(rest[i].first, profile)
            if (forceSwitch && hasAlt && cl == cursorCluster) continue
            var ts = RadioEngine.transitionScore(cursor, rest[i].first, recentArtists) + rest[i].second * 0.15
            if (!forceSwitch && cl == cursorCluster) ts += 1.5
            if (ts > bs) { bs = ts; bi = i }
          }
          val nxt = rest.removeAt(bi)
          val nc = RadioEngine.assignCluster(nxt.first, profile)
          streak = if (nc == cursorCluster) streak + 1 else 0
          path.add(nxt); cursor = nxt.first; cursorCluster = nc
        }
        for (p in path) { if (queue.size >= 6) break; queue.add(p.first) }
        onQueue(queue.toList())
        if (cands.isEmpty()) break
      }
    } finally { filling = false }
  }

  fun next() {
    scope.launch {
      current?.let { Store.addHistory(ctx, it.id) }
      previous = current
      fill()
      current = queue.removeFirstOrNull()
      if (current != null) {
        if (current!!.artistId != null) { recentArtists.add(0, current!!.artistId!!); if (recentArtists.size > 3) recentArtists.removeLast() }
        val (_, r) = RadioEngine.scoreTrack(current!!, profile, emptyMap(), emptyMap(), Store.history(ctx), previous, recentArtists)
        reasons = r
        onCurrent(current!!, reasons)
        playCurrent()
      }
    }
  }

  fun skip() { next() }

  // réordonne la file (drag & drop dans l'UI)
  fun move(from: Int, to: Int) {
    if (from == to || from < 0 || to < 0 || from >= queue.size || to >= queue.size) return
    val t = queue.removeAt(from)
    queue.add(to, t)
    onQueue(queue.toList())
  }

  // retire un morceau de la file (swipe dans l'UI)
  fun removeAt(i: Int): Track? {
    if (i < 0 || i >= queue.size) return null
    val t = queue.removeAt(i)
    onQueue(queue.toList())
    scope.launch { fill() }
    return t
  }

  // réessaie après une erreur réseau
  fun retry() { consecutiveFails = 0; next() }
  fun like(): Boolean = current?.let { Store.toggleLike(ctx, it.id) } ?: false
  fun dislike() { next() }

  fun playAt(i: Int) {
    if (i < 0) return
    if (i >= queue.size) { next(); return }
    val t = queue.removeAt(i)
    queue.add(0, t)
    next()
  }

  private fun playCurrent() {
    val t = current ?: return
    scope.launch {
      // 1) annonce du DJ
      if (Store.djEnabled) {
        djCounter++
        val wantVoice = first || djCounter % Store.freq == 0
        if (wantVoice) {
          val text = if (first) voice.introLine(name, animator, label, profile.count)
            else if (djCounter % 5 == 0) voice.imagingLine(name, animator)
            else voice.nextLine(t.artist, t.title, name, animator, reasons.firstOrNull())
          if (Store.jingles && (first || djCounter % 5 == 0)) voice.jingle(name)
          voice.speak(text) { scope.launch { playMusic(t) } }
          first = false
          return@launch
        }
      }
      first = false
      playMusic(t)
    }
  }

  private var consecutiveFails = 0

  private suspend fun playMusic(t: Track) {
    // source : fichier téléchargé (hors-ligne) > YouTube intégral gratuit (Piped) > extrait 30 s (Deezer/iTunes)
    var url = withContext(Dispatchers.IO) {
      t.localPath?.let { "file://$it" }
        ?: run {
          // YouTube intégral, mais borné dans le temps : au-delà on prend l'extrait 30 s
          try {
            kotlinx.coroutines.withTimeout(20000) {
              val vid = t.ytId ?: Net.ytFindTrack(t)?.id?.also { t.ytId = it }
              if (vid != null) Net.ytStreamUrl(vid)?.let { return@withTimeout it }
            }
          } catch (e: Exception) { /* timeout ou erreur Piped -> extrait 30 s */ }
          t.previewUrl
        }
    }
    // pas de flux (YouTube bot-blocké, preview vide) : on cherche un extrait 30 s via Deezer
    if (url.isBlank()) {
      val dz = try {
        withContext(Dispatchers.IO) { kotlinx.coroutines.withTimeout(15000) { Net.dzPreviewFor(t) } }
      } catch (e: Exception) { null }
      if (!dz.isNullOrBlank()) { url = dz; t.previewUrl = dz }
    }
    if (url.isBlank()) {
      // aucun flux trouvable : on saute mais avec une garde anti-boucle infinie
      consecutiveFails++
      if (consecutiveFails >= 5) {
        consecutiveFails = 0
        onError("Connexion perdue ou aucun flux trouvé — nouvel essai…")
        return // la radio attend un appui sur « Réessayer »
      }
      next(); return
    }
    consecutiveFails = 0
    val src = when {
      url.startsWith("file://") -> "💾 hors-ligne"
      url.contains("googlevideo") || url.contains("youtube") -> "▶ YouTube intégral"
      else -> "⏱ extrait 30 s"
    }
    PlayerService.playTrack(ctx, t, url, t.title, t.artist, t.albumArt) // compagnon : démarre le service + joue
    onQueue(queue.toList())
    Controller.onEnded = { next() }
    // préremplit la file
    scope.launch { fill() }
    Widgets.refreshAll(ctx)
    Unit
  }
}
