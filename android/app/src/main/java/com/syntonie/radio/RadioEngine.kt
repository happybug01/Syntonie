package com.syntonie.radio

import com.syntonie.model.Profile
import com.syntonie.model.Track
import com.syntonie.net.Net
import kotlin.math.exp
import kotlin.math.sqrt
import kotlin.random.Random

// Moteur de radio : profil (k-means) + scoring + file en chaîne, comme la version web.
object RadioEngine {

  private fun mulberry32(seed: Int): () -> Double {
    var s = seed
    return {
      s = (s + 0x6D2B79F5).toInt()
      var t = s
      t = (t * (t xor (t ushr 15)) + 1) xor t
      t = (t + (t * (t xor (t ushr 7))) * 61) xor t
      ((t xor (t ushr 14)) ushr 0).toDouble() / 4294967296.0
    }
  }
  private fun dist2(a: List<Double>, b: List<Double>): Double {
    var s = 0.0
    for (i in a.indices) { val d = a[i] - b[i]; s += d * d }
    return s
  }
  private fun kmeans(points: List<List<Double>>, k: Int, seed: Int = 42): Pair<List<MutableList<Double>>, IntArray> {
    val rnd = mulberry32(seed)
    val centroids = mutableListOf(points[(rnd() * points.size).toInt()].toMutableList())
    while (centroids.size < k) {
      val d2 = points.map { p -> centroids.minOf { c -> dist2(p, c) } }
      val sum = d2.sum().takeIf { it > 0 } ?: 1.0
      var r = rnd() * sum; var idx = 0
      for (i in d2.indices) { r -= d2[i]; if (r <= 0) { idx = i; break } }
      centroids.add(points[idx].toMutableList())
    }
    val assign = IntArray(points.size)
    repeat(30) {
      for (i in points.indices) {
        var best = 0; var bd = Double.MAX_VALUE
        for (c in centroids.indices) { val d = dist2(points[i], centroids[c]); if (d < bd) { bd = d; best = c } }
        assign[i] = best
      }
      val sums = Array(centroids.size) { DoubleArray(centroids[0].size) }
      val cnt = IntArray(centroids.size)
      points.forEachIndexed { i, p -> val a = assign[i]; cnt[a]++; p.forEachIndexed { j, v -> sums[a][j] += v } }
      centroids.forEachIndexed { ci, c -> if (cnt[ci] > 0) c.forEachIndexed { j, _ -> c[j] = sums[ci][j] / cnt[ci] } }
    }
    return centroids to assign
  }

  private fun vecOf(t: Track, genreList: List<String>, hasFeat: Boolean): List<Double> {
    val v = genreList.map { g -> if (t.genres.contains(g)) 1.0 else 0.0 }.toMutableList()
    if (hasFeat) {
      val f = t.features ?: emptyMap()
      v += listOf(f["energy"] ?: 0.5, f["danceability"] ?: 0.5, f["valence"] ?: 0.5, f["acousticness"] ?: 0.2, (f["tempo"] ?: 120.0) / 180.0)
    }
    return v
  }

  fun buildProfile(tracks: List<Track>): Profile {
    if (tracks.isEmpty()) return Profile(0, emptyMap(), emptyMap(), listOf(Profile.Cluster("variétés", 0)), emptyList(), emptyList(), false, null, null, emptyMap(), emptyList(), emptyList(), emptyList(), null)
    val sample = if (tracks.size > 400) List(400) { i -> tracks[i * tracks.size / 400] } else tracks
    val genreW = HashMap<String, Double>(); val artistW = HashMap<String, Double>()
    val years = mutableListOf<Int>(); val pops = mutableListOf<Int>()
    val featAcc = HashMap<String, MutableList<Double>>()
    for (t in sample) {
      t.genres.forEach { genreW[it] = (genreW[it] ?: 0.0) + 1 }
      t.artistId?.let { artistW[it] = (artistW[it] ?: 0.0) + 1 }
      t.year?.let { years.add(it) }
      t.popularity?.let { pops.add(it) }
      t.features?.forEach { (k, v) -> featAcc.getOrPut(k) { mutableListOf() }.add(v) }
    }
    val maxG = genreW.values.maxOrNull() ?: 1.0
    genreW.replaceAll { _, v -> v / maxG }
    val maxA = artistW.values.maxOrNull() ?: 1.0
    artistW.replaceAll { _, v -> v / maxA }
    val genres = genreW.entries.sortedByDescending { it.value }.map { it.key }
    val genreList = genres.take(12)
    val hasFeat = sample.any { it.features != null }
    val points = sample.map { vecOf(it, genreList, hasFeat) }
    // k borné par le nombre de points (sinon AIOOBE avec 1-2 morceaux)
    val kk = minOf(maxOf(3, minOf(10, sqrt(sample.size / 8.0).toInt())), sample.size.coerceAtLeast(1))
    val (centroids, assign) = if (points.isEmpty()) emptyList<List<Double>>() to IntArray(0) else kmeans(points, kk)
    val clusters = centroids.mapIndexed { ci, c ->
      val members = sample.filterIndexed { i, _ -> assign[i] == ci } // NB: assign a la taille de points, pas des centroïdes
      val gc = HashMap<String, Int>()
      members.forEach { t -> t.genres.forEach { gc[it] = (gc[it] ?: 0) + 1 } }
      val genre = gc.entries.maxByOrNull { it.value }?.key ?: "variétés"
      Profile.Cluster(genre, members.size)
    }.filter { it.count > 0 }.sortedByDescending { it.count }
    val finalCentroids = if (centroids.isEmpty() && points.isNotEmpty()) listOf(points[0]) else centroids
    val finalClusters = if (clusters.isEmpty()) listOf(Profile.Cluster("variétés", sample.size)) else clusters
    return Profile(
      count = tracks.size, genreW = genreW, artistW = artistW, clusters = finalClusters, centroids = finalCentroids,
      genreList = genreList, hasFeat = hasFeat,
      popMean = pops.average().takeIf { pops.isNotEmpty() },
      yearMean = years.average().takeIf { years.isNotEmpty() },
      featMean = featAcc.mapValues { (_, v) -> v.average() },
      seedArtists = artistW.entries.sortedByDescending { it.value }.take(10)
        .map { (id, _) -> id to (sample.firstOrNull { it.artistId == id }?.artist ?: id) },
      seedGenres = genres.take(6),
      seedTrackIds = sample.take(50).map { it.id.removePrefix("spotify:") },
      topGenre = genres.firstOrNull()
    )
  }

  fun assignCluster(t: Track?, profile: Profile): String {
    if (t == null) return "variétés"
    if (profile.centroids.isEmpty()) return t.genres.firstOrNull() ?: "variétés"
    val v = vecOf(t, profile.genreList, profile.hasFeat)
    var best = 0; var bd = Double.MAX_VALUE
    profile.centroids.forEachIndexed { i, c -> val d = dist2(v, c); if (d < bd) { bd = d; best = i } }
    return profile.clusters.getOrNull(best)?.key ?: "variétés"
  }

  private fun gauss(x: Double, mu: Double, sigma: Double) = exp(-((x - mu) * (x - mu)) / (2 * sigma * sigma))

  fun transitionScore(prev: Track?, cand: Track, recentArtists: List<String>): Double {
    if (prev == null) return 0.0
    var s = 0.0
    val pg = prev.genres; val cg = cand.genres
    if (pg.isNotEmpty() && cg.isNotEmpty()) {
      val inter = pg.count { cg.contains(it) }
      s += 2.0 * inter / maxOf(pg.size, cg.size)
    }
    if (cand.artistId != null && recentArtists.any { it == cand.artistId }) s -= 6.0
    if (prev.features != null && cand.features != null) {
      s += 1.2 * (1 - kotlin.math.abs((prev.features!!["energy"] ?: 0.5) - (cand.features!!["energy"] ?: 0.5)))
      s += 0.8 * (1 - kotlin.math.abs((prev.features!!["valence"] ?: 0.5) - (cand.features!!["valence"] ?: 0.5)))
      s += 0.6 * gauss(kotlin.math.abs((prev.features!!["tempo"] ?: 120.0) - (cand.features!!["tempo"] ?: 120.0)), 0.0, 25.0)
    }
    return s
  }

  fun scoreTrack(t: Track, profile: Profile, feedbackArtists: Map<String, Double>, feedbackGenres: Map<String, Double>, history: Set<String>, prev: Track?, recentArtists: List<String>): Pair<Double, List<String>> {
    var s = 0.0; val reasons = mutableListOf<String>()
    if (t.genres.isNotEmpty()) {
      val g = t.genres.map { profile.genreW[it] ?: 0.0 }.average()
      s += g * 2
      val best = t.genres.maxByOrNull { profile.genreW[it] ?: 0.0 }!!
      if ((profile.genreW[best] ?: 0.0) > 0.25) reasons.add("genre « $best » très présent dans ta playlist")
    }
    if (t.artistId != null && (profile.artistW[t.artistId] ?: 0.0) > 0.15) {
      s += 0.8; reasons.add("artiste déjà dans ta playlist (${t.artist.split(",")[0]})")
    }
    if (t.popularity != null && profile.popMean != null) s += gauss(t.popularity.toDouble(), profile.popMean!!, 25.0) * 1.2
    if (t.year != null && profile.yearMean != null) {
      s += gauss(t.year.toDouble(), profile.yearMean!!, 10.0)
      if (kotlin.math.abs(t.year - profile.yearMean!!.toInt()) < 4) reasons.add("sorti en ${t.year}, comme la plupart de tes morceaux")
    }
    val fb = (t.artistId?.let { feedbackArtists[it] ?: 0.0 } ?: 0.0) + t.genres.sumOf { feedbackGenres[it] ?: 0.0 }
    if (fb != 0.0) { s += fb; if (fb > 0) reasons.add("tu as aimé des morceaux comme celui-ci 👍") }
    if (prev != null) {
      s += transitionScore(prev, t, recentArtists) * 1.2
      if (assignCluster(t, profile) == assignCluster(prev, profile) && prev.genres.any { t.genres.contains(it) })
        reasons.add("s'enchaîne bien avec le morceau précédent")
    }
    if (history.contains(t.id)) s -= 100.0
    return s to reasons
  }

  // découverte de morceaux similaires via Deezer (top artistes + radios de genre + recherche)
  suspend fun discover(profile: Profile, exclude: Set<String>): List<Track> {
    val out = mutableListOf<Track>()
    val seedIds = profile.seedArtists.mapNotNull { it.first.toLongOrNull() }.take(8)
    val related = HashSet<Long>()
    for (a in seedIds.take(5)) related += Net.dzArtistRelated(a).take(4)
    for (aid in (seedIds + related).distinct().take(20)) {
      out += Net.dzArtistTop(aid, 30)
    }
    for (g in profile.seedGenres.take(3)) out += Net.dzGenreRadios(g)
    for (g in profile.seedGenres.take(2)) out += Net.dzSearchTrack("genre:\"$g\"", 20)
    return out.filter { it.previewUrl.isNotBlank() && !exclude.contains(it.id) }
      .distinctBy { it.id }
  }

  // identité de la radio (nom + animateur) déterministe
  private val NAME_PATTERNS_GENERIC = listOf("Radio {X}", "{X} FM", "Fréquence {X}", "Ondes {X}", "{X} Live", "{X} Station", "Le {X} Club", "{X} Vibes")
  private val PERSONAS = listOf("Léa", "Max", "Nina", "Jules", "Sofia", "Karim", "Inès", "Théo")
  fun generateIdentity(label: String, profile: Profile): Pair<String, String> {
    val base = label.replace(Regex("\\.[a-z0-9]+$", RegexOption.IGNORE_CASE), "")
      .replace(Regex("[_-]+"), " ").trim().take(40).ifBlank { "Syntonie" }
    var h = 0
    for (c in base.lowercase()) h = (h * 31 + c.code) xor (h ushr 16)
    h = h.toInt()
    val genre = (profile.topGenre ?: "").lowercase()
    val patterns = when {
      Regex("rap|hip.?hop|trap|drill").containsMatchIn(genre) -> listOf("Boom {X}", "{X} 9.2 FM", "Block {X}")
      Regex("electro|techno|house|edm|dance|club").containsMatchIn(genre) -> listOf("Voltage {X}", "Néon {X}", "Pulse {X}")
      Regex("jazz|blues|soul|funk").containsMatchIn(genre) -> listOf("Blue {X}", "Velours {X}", "Smoky {X}")
      Regex("rock|metal|punk|indie|grunge").containsMatchIn(genre) -> listOf("{X} Rock", "Feedback {X}", "Loud {X}")
      Regex("pop|chanson|variété|franç|french|disco").containsMatchIn(genre) -> listOf("{X} Pop", "La {X} Wave", "Ondes {X}")
      Regex("reggae|afro|world|latino").containsMatchIn(genre) -> listOf("Sun {X}", "{X} Vibes", "Island {X}")
      else -> NAME_PATTERNS_GENERIC
    }
    val name = patterns[Math.floorMod(h, patterns.size)].replace("{X}", base)
    val persona = when {
      Regex("rap|hip.?hop|trap|drill|urbain").containsMatchIn(genre) -> "Max"
      Regex("electro|techno|house|dance|club").containsMatchIn(genre) -> "Jules"
      Regex("jazz|soul|funk|chill|acoustic|folk|ambient").containsMatchIn(genre) -> "Nina"
      Regex("rock|metal|punk|indie|grunge").containsMatchIn(genre) -> "Karim"
      Regex("pop|chanson|variété|franç|french|disco").containsMatchIn(genre) -> "Léa"
      Regex("reggae|afro|world|latino").containsMatchIn(genre) -> "Sofia"
      else -> PERSONAS[Math.floorMod(h, PERSONAS.size)]
    }
    return name to persona
  }
}
