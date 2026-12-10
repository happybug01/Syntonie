package com.syntonie.model

data class Track(
  val id: String,
  val platform: String,
  val title: String,
  val artist: String,
  val artistId: String? = null,
  val album: String = "",
  val albumArt: String = "",
  val durationMs: Long = 0,
  var previewUrl: String = "",
  val externalUrl: String = "",
  var genres: List<String> = emptyList(),
  val popularity: Int? = null,
  val year: Int? = null,
  val features: Map<String, Double>? = null,
  var ytId: String? = null,
  var localPath: String? = null
)

data class RadioRec(
  val id: String,
  val platform: String,
  val label: String,
  val name: String,
  val animator: String,
  val seedsJson: String,
  val createdAt: Long
)

data class Profile(
  val count: Int,
  val genreW: Map<String, Double>,
  val artistW: Map<String, Double>,
  val clusters: List<Cluster>,
  val centroids: List<List<Double>>,
  val genreList: List<String>,
  val hasFeat: Boolean,
  val popMean: Double?,
  val yearMean: Double?,
  val featMean: Map<String, Double?>,
  val seedArtists: List<Pair<String, String>>,
  val seedGenres: List<String>,
  val seedTrackIds: List<String>,
  val topGenre: String?
) { data class Cluster(val key: String, val count: Int) }
