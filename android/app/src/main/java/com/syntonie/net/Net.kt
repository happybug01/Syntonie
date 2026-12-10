package com.syntonie.net

import com.syntonie.model.Track
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

object Net {
  val http = OkHttpClient.Builder()
    .connectTimeout(15, TimeUnit.SECONDS).readTimeout(30, TimeUnit.SECONDS)
    .build()
  // client rapide pour la découverte YouTube/Piped : on ne veut pas bloquer la radio
  val fastHttp = OkHttpClient.Builder()
    .connectTimeout(6, TimeUnit.SECONDS).readTimeout(10, TimeUnit.SECONDS)
    .build()

  suspend fun getJson(url: String, headers: Map<String, String> = emptyMap()): JSONObject = withContext(Dispatchers.IO) {
    val rb = Request.Builder().url(url)
    headers.forEach { (k, v) -> rb.header(k, v) }
    val res = http.newCall(rb.build()).execute()
    val body = res.body?.string() ?: throw Exception("HTTP ${res.code}")
    if (!res.isSuccessful) throw Exception("HTTP ${res.code}: ${body.take(120)}")
    JSONObject(body)
  }
  suspend fun getJsonOrNull(url: String, headers: Map<String, String> = emptyMap()): JSONObject? = try { getJson(url, headers) } catch (e: Exception) { null }
  suspend fun getBytes(url: String, headers: Map<String, String> = emptyMap()): ByteArray = withContext(Dispatchers.IO) {
    val rb = Request.Builder().url(url)
    headers.forEach { (k, v) -> rb.header(k, v) }
    val res = http.newCall(rb.build()).execute()
    if (!res.isSuccessful) throw Exception("HTTP ${res.code}")
    res.body?.bytes() ?: throw Exception("corps vide")
  }
  private fun enc(s: String) = URLEncoder.encode(s, "UTF-8")

  // ---------------- DEEZER (API publique, pas de CORS côté app) ----------------
  suspend fun dz(path: String): JSONObject = getJson("https://api.deezer.com$path")
  suspend fun dzTrack(id: Long): Track? = try { dz("/track/$id").let { if (it.has("error")) null else dzNormalize(it) } } catch (e: Exception) { null }
  fun dzNormalize(t: JSONObject): Track {
    val artist = t.optJSONObject("artist")
    val album = t.optJSONObject("album")
    return Track(
      id = "deezer:${t.getLong("id")}", platform = "deezer",
      title = t.optString("title"), artist = artist?.optString("name") ?: "Inconnu",
      artistId = artist?.opt("id")?.toString(),
      album = album?.optString("title") ?: "",
      albumArt = album?.optString("cover_big") ?: album?.optString("cover_medium") ?: "",
      durationMs = t.optLong("duration") * 1000,
      previewUrl = t.optString("preview"),
      externalUrl = t.optString("link"),
      popularity = if (t.has("rank")) (t.getLong("rank") / 10000).toInt().coerceAtMost(100) else null,
      year = t.optString("release_date").take(4).toIntOrNull()
    )
  }
  suspend fun dzPlaylist(id: String): Pair<String, List<Track>> {
    val pl = dz("/playlist/$id")
    if (pl.has("error")) throw Exception(pl.getJSONObject("error").optString("message"))
    val tracks = mutableListOf<Track>()
    var index = 0
    while (tracks.size < 2000) {
      val r = dz("/playlist/$id/tracks?limit=100&index=$index")
      if (r.has("error")) break
      val data = r.optJSONArray("data") ?: break
      for (i in 0 until data.length()) tracks.add(dzNormalize(data.getJSONObject(i)))
      if (r.isNull("next") || data.length() == 0) break
      index += 100
    }
    attachArtistGenres(tracks)
    return pl.optString("title") to tracks
  }
  // genres via l'endpoint /artist/{id} (les listes Deezer n'ont pas le genre sur le track)
  private val artistGenreCache = HashMap<Long, List<String>>()
  suspend fun attachArtistGenres(tracks: List<Track>) {
    val artistIds = tracks.mapNotNull { it.artistId?.toLongOrNull() }.distinct().take(80)
    for (aid in artistIds) {
      if (artistGenreCache.containsKey(aid)) continue
      try {
        val a = getJsonOrNull("https://api.deezer.com/artist/$aid") ?: continue
        val gArr = a.optJSONObject("genres")?.optJSONArray("data") ?: a.optJSONArray("data")
        val genres = (0 until (gArr?.length() ?: 0)).map { gArr!!.getJSONObject(it).getString("name").lowercase() }
        artistGenreCache[aid] = genres
      } catch (e: Exception) { artistGenreCache[aid] = emptyList() }
    }
    for (t in tracks) {
      t.artistId?.toLongOrNull()?.let { aid -> artistGenreCache[aid]?.let { g -> t.genres = g } }
    }
  }

  // extrait 30 s Deezer pour un morceau donné (fallback quand YouTube bloque le flux)
  suspend fun dzPreviewFor(t: Track): String? {
    if (t.previewUrl.isNotBlank()) return t.previewUrl
    val q = "${t.artist} ${t.title}".take(100)
    val found = dzSearchTrack("track:\"${t.title}\" artist:\"${t.artist}\"".take(120), 8)
    val all = found.ifEmpty { dzSearchTrack(q, 8) }
    if (all.isEmpty()) return null
    val title = t.title.lowercase()
    val artist = t.artist.lowercase().split(",")[0].trim()
    val durS = if (t.durationMs > 0) t.durationMs / 1000 else 0L
    var best: Track? = null; var bestScore = Int.MIN_VALUE
    for (c in all) {
      if (c.previewUrl.isBlank()) continue
      var sc = 0
      val ct = c.title.lowercase()
      if (ct.contains(title)) sc += 3
      if (c.artist.lowercase().contains(artist)) sc += 2
      if (durS > 0 && c.durationMs > 0) {
        val d = kotlin.math.abs(c.durationMs - t.durationMs) / t.durationMs.toDouble()
        sc += if (d < 0.1) 3 else if (d < 0.25) 1 else -2
      }
      if (sc > bestScore) { bestScore = sc; best = c }
    }
    return (best ?: all.firstOrNull { it.previewUrl.isNotBlank() })?.previewUrl?.takeIf { it.isNotBlank() }
  }
  suspend fun dzSearchTrack(q: String, limit: Int = 5): List<Track> {
    val r = getJsonOrNull("https://api.deezer.com/search?q=${enc(q)}&limit=$limit") ?: return emptyList()
    val data = r.optJSONArray("data") ?: return emptyList()
    return (0 until data.length()).map { dzNormalize(data.getJSONObject(it)) }
  }
  suspend fun dzSearchPlaylist(q: String): List<Pair<String, String>> {
    val r = getJsonOrNull("https://api.deezer.com/search/playlist?q=${enc(q)}&limit=20") ?: return emptyList()
    val data = r.optJSONArray("data") ?: return emptyList()
    return (0 until data.length()).map { val o = data.getJSONObject(it); o.getString("id") to o.getString("title") }
  }
  suspend fun dzArtistTop(id: Long, limit: Int = 30): List<Track> {
    val r = getJsonOrNull("https://api.deezer.com/artist/$id/top?limit=$limit") ?: return emptyList()
    val data = r.optJSONArray("data") ?: return emptyList()
    return (0 until data.length()).map { dzNormalize(data.getJSONObject(it)) }
  }
  suspend fun dzArtistRelated(id: Long): List<Long> {
    val r = getJsonOrNull("https://api.deezer.com/artist/$id/related") ?: return emptyList()
    val data = r.optJSONArray("data") ?: return emptyList()
    return (0 until data.length()).map { data.getJSONObject(it).getLong("id") }
  }
  suspend fun dzGenreRadios(genreName: String): List<Track> {
    val out = mutableListOf<Track>()
    try {
      val genres = dz("/genre").optJSONArray("data") ?: return out
      for (i in 0 until genres.length()) {
        val g = genres.getJSONObject(i)
        if (!g.getString("name").lowercase().contains(genreName.lowercase()) &&
            !genreName.lowercase().contains(g.getString("name").lowercase())) continue
        val radios = getJsonOrNull("https://api.deezer.com/genre/${g.getLong("id")}/radios")?.optJSONArray("data") ?: continue
        for (j in 0 until minOf(2, radios.length())) {
          val tr = getJsonOrNull("https://api.deezer.com/radio/${radios.getJSONObject(j).getLong("id")}/tracks?limit=40")?.optJSONArray("data") ?: continue
          for (k in 0 until tr.length()) out.add(dzNormalize(tr.getJSONObject(k)))
        }
      }
    } catch (e: Exception) { }
    return out
  }

  // ---------------- iTunes (aperçus 30 s, pochettes) ----------------
  suspend fun itunesSearch(term: String, limit: Int = 8): List<Track> {
    val r = getJson("https://itunes.apple.com/search?term=${enc(term)}&entity=song&limit=$limit&country=FR")
    val res = r.optJSONArray("results") ?: return emptyList()
    return (0 until res.length()).mapNotNull { o ->
      val t = res.getJSONObject(o)
      if (!t.has("previewUrl")) null else Track(
        id = "itunes:${t.getLong("trackId")}", platform = "apple",
        title = t.optString("trackName"), artist = t.optString("artistName"),
        artistId = t.optString("artistName"),
        album = t.optString("collectionName"),
        albumArt = t.optString("artworkUrl100").replace("100x100", "600x600"),
        durationMs = t.optLong("trackTimeMillis"),
        previewUrl = t.getString("previewUrl"),
        externalUrl = t.optString("trackViewUrl"),
        genres = listOfNotNull(t.optString("primaryGenreName").lowercase().takeIf { it.isNotBlank() }),
        year = t.optString("releaseDate").take(4).toIntOrNull()
      )
    }
  }

  // ---------------- YouTube sans clé : instances Piped ----------------
  private val PIPED = listOf("https://api.piped.private.coffee", "https://pipedapi.ducks.party")
  var pipedInstance: String? = null
  data class YtVideo(val id: String, val title: String, val dur: Int)
  private suspend fun getJsonFast(url: String): JSONObject = withContext(Dispatchers.IO) {
    val res = fastHttp.newCall(Request.Builder().url(url).build()).execute()
    val body = res.body?.string() ?: throw Exception("HTTP ${res.code}")
    if (!res.isSuccessful) throw Exception("HTTP ${res.code}")
    JSONObject(body)
  }
  suspend fun ytSearch(q: String): List<YtVideo> {
    val order = listOfNotNull(pipedInstance) + PIPED.filter { it != pipedInstance }
    for (b in order.distinct()) {
      try {
        val j = getJsonFast("$b/search?q=${enc(q)}&filter=videos")
        val items = j.optJSONArray("items") ?: continue
        val out = mutableListOf<YtVideo>()
        for (i in 0 until minOf(12, items.length())) {
          val it = items.getJSONObject(i)
          val url = it.optString("url")
          if (!url.contains("watch?v=")) continue
          out.add(YtVideo(url.substringAfter("v=").take(11), it.optString("title"), it.optInt("duration")))
        }
        if (out.isNotEmpty()) { pipedInstance = b; return out }
      } catch (e: Exception) { }
    }
    return emptyList()
  }
  // meilleure URL de flux audio directe (lecture intégrale gratuite)
  suspend fun ytStreamUrl(videoId: String): String? {
    val order = listOfNotNull(pipedInstance) + PIPED.filter { it != pipedInstance }
    for (b in order.distinct()) {
      try {
        val j = getJsonFast("$b/streams/$videoId")
        val streams = j.optJSONArray("audioStreams") ?: continue
        var best: JSONObject? = null; var bestBitrate = -1
        for (i in 0 until streams.length()) {
          val s = streams.getJSONObject(i)
          val br = s.optInt("bitrate")
          if (br > bestBitrate && s.optString("url").isNotBlank()) { bestBitrate = br; best = s }
        }
        val url = best?.optString("url") ?: continue
        pipedInstance = b
        return url
      } catch (e: Exception) { }
    }
    return null
  }
  suspend fun ytFindTrack(t: Track): YtVideo? {
    val vids = ytSearch("${t.artist} - ${t.title}".take(120))
    if (vids.isEmpty()) return null
    val title = t.title.lowercase(); val artist = t.artist.lowercase().split(",")[0]
    val durS = if (t.durationMs > 0) t.durationMs / 1000 else 0L
    var best: YtVideo? = null; var bestScore = Int.MIN_VALUE
    for (v in vids) {
      if (v.dur in 1..24) continue
      val vt = v.title.lowercase()
      var score = 0
      if (vt.contains(title)) score += 3
      if (vt.contains(artist)) score += 2
      if ("official|audio".toRegex().containsMatchIn(vt)) score += 1
      if ("live|concert|shorts".toRegex().containsMatchIn(vt)) score -= 2
      if (durS > 0 && v.dur > 0) {
        val d = kotlin.math.abs(v.dur - durS) / durS.toDouble()
        score += if (d < 0.1) 3 else if (d < 0.25) 1 else -2
      }
      if (score > bestScore) { bestScore = score; best = v }
    }
    return best ?: vids.firstOrNull { it.dur >= 25 } ?: vids.firstOrNull()
  }

  // ---------------- voix ----------------
  fun gttsUrl(text: String, lang: String = "fr") =
    "https://translate.google.com/translate_tts?ie=UTF-8&tl=$lang&client=tw-ob&q=${enc(text.take(180))}"

  suspend fun elevenLabsTts(key: String, voice: String, text: String): ByteArray = withContext(Dispatchers.IO) {
    val body = JSONObject().put("text", text).put("model_id", "eleven_multilingual_v2")
      .put("voice_settings", JSONObject().put("stability", 0.45).put("similarity_boost", 0.85)).toString()
    val req = Request.Builder().url("https://api.elevenlabs.io/v1/text-to-speech/$voice?output_format=mp3_44100_128")
      .post(body.toRequestBody("application/json; charset=utf-8".toMediaType()))
      .header("xi-api-key", key).build()
    val res = http.newCall(req).execute()
    if (!res.isSuccessful) throw Exception("ElevenLabs HTTP ${res.code}")
    res.body?.bytes() ?: throw Exception("corps vide")
  }

  // ---------------- Spotify Web API (token OAuth) ----------------
  const val SPOTIFY_CLIENT_ID = "f928c5ca20b14678bc8bb39c76e59dbc"
  suspend fun spotifyApi(token: String, path: String): JSONObject {
    val url = if (path.startsWith("http")) path else "https://api.spotify.com/v1$path"
    return getJson(url, mapOf("Authorization" to "Bearer $token"))
  }
  suspend fun spotifyRefresh(clientId: String, refresh: String): JSONObject {
    val form = okhttp3.FormBody.Builder()
      .add("client_id", clientId).add("grant_type", "refresh_token").add("refresh_token", refresh).build()
    val req = Request.Builder().url("https://accounts.spotify.com/api/token")
      .post(form).header("Content-Type", "application/x-www-form-urlencoded").build()
    val res = http.newCall(req).execute()
    val body = res.body?.string() ?: throw Exception("HTTP ${res.code}")
    if (!res.isSuccessful) throw Exception("refresh Spotify: $body")
    return JSONObject(body)
  }
  suspend fun spotifyExchangeCode(clientId: String, code: String, redirectUri: String, verifier: String): JSONObject {
    val form = okhttp3.FormBody.Builder()
      .add("client_id", clientId).add("grant_type", "authorization_code")
      .add("code", code).add("redirect_uri", redirectUri).add("code_verifier", verifier).build()
    val req = Request.Builder().url("https://accounts.spotify.com/api/token")
      .post(form).header("Content-Type", "application/x-www-form-urlencoded").build()
    val res = http.newCall(req).execute()
    val body = res.body?.string() ?: throw Exception("HTTP ${res.code}")
    if (!res.isSuccessful) throw Exception("échange code Spotify: $body")
    return JSONObject(body)
  }
  fun spotifyNormalize(t: JSONObject): Track {
    val artists = t.optJSONArray("artists")
    val album = t.optJSONObject("album")
    val images = album?.optJSONArray("images")
    return Track(
      id = "spotify:${t.getString("id")}", platform = "spotify",
      title = t.optString("name"),
      artist = (0 until (artists?.length() ?: 0)).joinToString(", ") { artists!!.getJSONObject(it).optString("name") }.ifBlank { "Inconnu" },
      artistId = artists?.optJSONObject(0)?.optString("id"),
      album = album?.optString("name") ?: "",
      albumArt = images?.optJSONObject(0)?.optString("url") ?: "",
      durationMs = t.optLong("duration_ms"),
      previewUrl = t.optString("preview_url"),
      externalUrl = t.optJSONObject("external_urls")?.optString("spotify") ?: "",
      popularity = if (t.has("popularity")) t.getInt("popularity") else null,
      year = album?.optString("release_date")?.take(4)?.toIntOrNull()
    )
  }
}
