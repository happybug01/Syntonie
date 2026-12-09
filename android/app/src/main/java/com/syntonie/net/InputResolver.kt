package com.syntonie.net

import android.net.Uri
import com.syntonie.model.Track

// Transforme un texte collé/partagé (liens Deezer/YouTube/SoundCloud/Apple, ou liste « Artiste — Titre ») en morceaux
object InputResolver {
  suspend fun resolve(v: String): List<Track> {
    Regex("deezer\\.com/[a-z-]+/playlist/(\\d+)", RegexOption.IGNORE_CASE).find(v)?.let { m ->
      val (_, tracks) = Net.dzPlaylist(m.groupValues[1])
      if (tracks.isNotEmpty()) return tracks
    }
    val ids = Regex("(?:youtube\\.com/(?:watch\\?[^\\s]*v=|shorts/|embed/)|youtu\\.be/)([\\w-]{11})").findAll(v).map { it.groupValues[1] }.toList()
    if (ids.isNotEmpty()) {
      val out = mutableListOf<Track>()
      for (id in ids.take(50)) {
        try {
          val o = Net.getJson("https://www.youtube.com/oembed?url=${Uri.encode("https://www.youtube.com/watch?v=$id")}&format=json")
          val title = o.optString("title").replace(Regex("\\([^)]*(official|video|lyric|audio|live|4k|hd|remaster)[^)]*\\)", RegexOption.IGNORE_CASE), "").trim()
          val author = o.optString("author_name")
          val dash = title.indexOf(" - ")
          val (a, t) = if (dash > 0) title.substring(0, dash).trim() to title.substring(dash + 3).trim() else author to title
          val hit = Net.dzSearchTrack("artist:\"$a\" track:\"$t\"", 3).firstOrNull()
            ?: Net.dzSearchTrack("$a $t", 3).firstOrNull()
            ?: Net.itunesSearch("$a $t", 3).firstOrNull()
          if (hit != null) out.add(hit.copy(ytId = id))
        } catch (e: Exception) { }
      }
      if (out.isNotEmpty()) return out
    }
    val lines = v.lines().map { it.trim() }.filter { it.isNotBlank() }
    if (lines.size > 1 || lines.firstOrNull()?.contains(Regex("\\s+[-–—]\\s+")) == true) {
      val out = mutableListOf<Track>()
      for (l in lines.take(100)) {
        val parts = l.split(Regex("\\s+[-–—]\\s+"))
        val (a, t) = if (parts.size >= 2) parts[0] to parts.drop(1).joinToString(" - ") else "" to l
        val hit = if (a.isNotBlank()) Net.dzSearchTrack("artist:\"$a\" track:\"$t\"", 3).firstOrNull() ?: Net.dzSearchTrack("$a $t", 3).firstOrNull()
                  else Net.dzSearchTrack(t, 3).firstOrNull()
        (hit ?: Net.itunesSearch("$a $t".trim(), 3).firstOrNull())?.let { out.add(it) }
      }
      if (out.isNotEmpty()) return out
    }
    return Net.dzSearchTrack(v, 10)
  }
}
