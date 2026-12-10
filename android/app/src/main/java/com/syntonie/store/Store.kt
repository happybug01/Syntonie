package com.syntonie.store

import android.content.Context
import com.syntonie.model.RadioRec
import com.syntonie.model.Track
import org.json.JSONArray
import org.json.JSONObject

object Store {
  private const val PREFS = "syntonie"
  fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  // ---- réglages antenne ----
  var engine: String // system | gtts | eleven
    get() = prefsHolder()?.getString("engine", "system") ?: "system"
    set(v) { prefsHolder()?.edit()?.putString("engine", v)?.apply() }
  var elevenKey: String
    get() = prefsHolder()?.getString("elevenKey", "") ?: ""
    set(v) { prefsHolder()?.edit()?.putString("elevenKey", v)?.apply() }
  var djEnabled: Boolean
    get() = prefsHolder()?.getBoolean("djEnabled", true) ?: true
    set(v) { prefsHolder()?.edit()?.putBoolean("djEnabled", v)?.apply() }
  var jingles: Boolean
    get() = prefsHolder()?.getBoolean("jingles", true) ?: true
    set(v) { prefsHolder()?.edit()?.putBoolean("jingles", v)?.apply() }
  var freq: Int
    get() = prefsHolder()?.getInt("freq", 1) ?: 1
    set(v) { prefsHolder()?.edit()?.putInt("freq", v)?.apply() }
  // minuterie de sommeil : timestamp de fin (0 = off)
  var sleepUntil: Long
    get() = prefsHolder()?.getLong("sleepUntil", 0) ?: 0
    set(v) { prefsHolder()?.edit()?.putLong("sleepUntil", v)?.apply() }
  // dernier check auto des mises à jour (pour ne le faire qu'une fois par semaine)
  var lastAutoUpdateCheck: Long
    get() = prefsHolder()?.getLong("lastUpdCheck", 0) ?: 0
    set(v) { prefsHolder()?.edit()?.putLong("lastUpdCheck", v)?.apply() }

  // ---- compte Spotify ----
  var spotifyToken: String
    get() = prefsHolder()?.getString("spToken", "") ?: ""
    set(v) { prefsHolder()?.edit()?.putString("spToken", v)?.apply() }
  var spotifyRefresh: String
    get() = prefsHolder()?.getString("spRefresh", "") ?: ""
    set(v) { prefsHolder()?.edit()?.putString("spRefresh", v)?.apply() }
  var spotifyExp: Long
    get() = prefsHolder()?.getLong("spExp", 0) ?: 0
    set(v) { prefsHolder()?.edit()?.putLong("spExp", v)?.apply() }

  private var ctxHolder: Context? = null
  private fun prefsHolder() = ctxHolder?.let { prefs(it) }
  fun init(ctx: Context) { ctxHolder = ctx.applicationContext }

  // ---- radios enregistrées ----
  fun getRadios(ctx: Context): MutableList<RadioRec> {
    val arr = JSONArray(prefs(ctx).getString("radios", "[]") ?: "[]")
    return (0 until arr.length()).map { i ->
      val o = arr.getJSONObject(i)
      RadioRec(o.getString("id"), o.getString("platform"), o.getString("label"),
        o.getString("name"), o.getString("animator"), o.getString("seeds"), o.getLong("createdAt"))
    }.toMutableList()
  }
  fun saveRadio(ctx: Context, rec: RadioRec) {
    val radios = getRadios(ctx).filter { !(it.platform == rec.platform && it.label == rec.label) }.toMutableList()
    radios.add(0, rec)
    prefs(ctx).edit().putString("radios", JSONArray(radios.map { r ->
      JSONObject().put("id", r.id).put("platform", r.platform).put("label", r.label)
        .put("name", r.name).put("animator", r.animator).put("seeds", r.seedsJson).put("createdAt", r.createdAt)
    }).toString()).apply()
  }

  // ---- (dé)sérialisation tracks ----
  fun trackToJson(t: Track) = JSONObject().apply {
    put("id", t.id); put("platform", t.platform); put("title", t.title); put("artist", t.artist)
    put("artistId", t.artistId ?: JSONObject.NULL); put("album", t.album); put("albumArt", t.albumArt)
    put("durationMs", t.durationMs); put("previewUrl", t.previewUrl); put("externalUrl", t.externalUrl)
    put("genres", JSONArray(t.genres)); put("popularity", t.popularity ?: JSONObject.NULL)
    put("year", t.year ?: JSONObject.NULL); put("ytId", t.ytId ?: JSONObject.NULL)
  }
  fun trackFromJson(o: JSONObject) = Track(
    o.getString("id"), o.getString("platform"), o.getString("title"), o.getString("artist"),
    if (o.optString("artistId").isEmpty() || o.isNull("artistId")) null else o.getString("artistId"),
    o.optString("album"), o.optString("albumArt"), o.optLong("durationMs"), o.optString("previewUrl"),
    o.optString("externalUrl"),
    (0 until (o.optJSONArray("genres")?.length() ?: 0)).map { o.getJSONArray("genres").getString(it) },
    if (o.isNull("popularity")) null else o.getInt("popularity"),
    if (o.isNull("year")) null else o.getInt("year"),
    null,
    if (o.isNull("ytId")) null else o.getString("ytId")
  )
  fun seedsToJson(tracks: List<Track>) = JSONArray(tracks.take(100).map { trackToJson(it) }).toString()
  fun seedsFromJson(json: String): List<Track> {
    val arr = JSONArray(json)
    return (0 until arr.length()).map { trackFromJson(arr.getJSONObject(it)) }
  }

  // ---- likes / historique / feedback ----
  fun likedIds(ctx: Context): MutableSet<String> {
    val arr = JSONArray(prefs(ctx).getString("liked", "[]") ?: "[]")
    return (0 until arr.length()).map { arr.getString(it) }.toMutableSet()
  }
  fun isLiked(ctx: Context, id: String): Boolean = likedIds(ctx).contains(id)
  fun toggleLike(ctx: Context, id: String): Boolean {
    val s = likedIds(ctx)
    val now = if (s.contains(id)) { s.remove(id); false } else { s.add(id); true }
    prefs(ctx).edit().putString("liked", JSONArray(s).toString()).apply()
    return now
  }
  fun addHistory(ctx: Context, id: String) {
    val arr = JSONArray(prefs(ctx).getString("history", "[]") ?: "[]")
    val list = (0 until arr.length()).map { arr.getString(it) }.toMutableList()
    list.remove(id); list.add(id)
    prefs(ctx).edit().putString("history", JSONArray(list.takeLast(300)).toString()).apply()
  }
  fun history(ctx: Context): Set<String> {
    val arr = JSONArray(prefs(ctx).getString("history", "[]") ?: "[]")
    return (0 until arr.length()).map { arr.getString(it) }.toSet()
  }
}
