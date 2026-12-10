package com.syntonie.net

import android.content.Context
import com.syntonie.model.RadioRec
import com.syntonie.store.Store
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject

// ============================================================
// Compte Syntonie dans l'APK — MÊME compte que le site web, via les
// API REST Firebase (aucun SDK/google-services requis) :
//   • Auth      : identitytoolkit.googleapis.com (email + mot de passe)
//   • Données   : Firestore REST, doc users/{uid}, champs = clés du site
// Synchro : radios, token Spotify, réglages de l'antenne.
// ============================================================
object Account {
  private const val API_KEY = "AIzaSyDQQ0JP-UEDVcFTm-Dnbo7jj0N4FOYgUoU"
  private const val PROJECT = "syntonie-fd67c"
  private const val AUTH = "https://identitytoolkit.googleapis.com/v1"
  private const val SECURE = "https://securetoken.googleapis.com/v1/token"
  private const val FS = "https://firestore.googleapis.com/v1/projects/$PROJECT/databases/(default)/documents"

  private fun p(ctx: Context) = Store.prefs(ctx)

  fun token(ctx: Context): String = p(ctx).getString("fbToken", "") ?: ""
  fun uid(ctx: Context): String = p(ctx).getString("fbUid", "") ?: ""
  fun email(ctx: Context): String = p(ctx).getString("fbEmail", "") ?: ""
  fun refreshToken(ctx: Context): String = p(ctx).getString("fbRefresh", "") ?: ""
  fun tokenExp(ctx: Context): Long = p(ctx).getLong("fbExp", 0)
  fun hasSession(ctx: Context): Boolean = token(ctx).isNotEmpty() && uid(ctx).isNotEmpty()

  private fun save(ctx: Context, j: JSONObject) {
    p(ctx).edit()
      .putString("fbToken", j.getString("idToken"))
      .putString("fbRefresh", j.optString("refreshToken"))
      .putString("fbUid", j.getString("localId"))
      .putString("fbEmail", j.optString("email"))
      .putLong("fbExp", System.currentTimeMillis() + j.optLong("expiresIn", 3600) * 1000 - 60000)
      .apply()
  }

  private suspend fun post(url: String, body: JSONObject): JSONObject = withContext(Dispatchers.IO) {
    val req = Request.Builder().url(url)
      .post(body.toString().toRequestBody("application/json".toMediaType()))
      .build()
    Net.http.newCall(req).execute().use { r ->
      val j = JSONObject(r.body?.string() ?: "{}")
      if (!r.isSuccessful) throw Exception(j.optJSONObject("error")?.optString("message") ?: "HTTP ${r.code}")
      j
    }
  }

  suspend fun signUp(ctx: Context, email: String, pass: String) = withContext(Dispatchers.IO) {
    save(ctx, post("$AUTH/accounts:signUp?key=$API_KEY",
      JSONObject().put("email", email).put("password", pass).put("returnSecureToken", true)))
  }

  suspend fun signIn(ctx: Context, email: String, pass: String) = withContext(Dispatchers.IO) {
    save(ctx, post("$AUTH/accounts:signInWithPassword?key=$API_KEY",
      JSONObject().put("email", email).put("password", pass).put("returnSecureToken", true)))
  }

  fun signOut(ctx: Context) {
    p(ctx).edit().remove("fbToken").remove("fbRefresh").remove("fbUid").remove("fbEmail").remove("fbExp").apply()
  }

  // rafraîchit le idToken si expiré
  suspend fun ensureToken(ctx: Context): String = withContext(Dispatchers.IO) {
    var t = token(ctx)
    if (t.isNotEmpty() && tokenExp(ctx) > System.currentTimeMillis() + 60000) return@withContext t
    val rt = refreshToken(ctx)
    if (rt.isNotEmpty()) {
      val j = post("$SECURE?key=$API_KEY",
        JSONObject().put("grant_type", "refresh_token").put("refresh_token", rt))
      p(ctx).edit()
        .putString("fbToken", j.getString("id_token"))
        .putString("fbRefresh", j.optString("refresh_token", rt))
        .putLong("fbExp", System.currentTimeMillis() + j.optLong("expires_in", 3600) * 1000 - 60000)
        .apply()
      t = token(ctx)
    }
    t
  }

  // ---------- Firestore REST ----------
  private fun docName(ctx: Context) = "projects/$PROJECT/databases/(default)/documents/users/${uid(ctx)}"

  suspend fun pull(ctx: Context): Boolean = withContext(Dispatchers.IO) {
    val t = ensureToken(ctx)
    if (t.isEmpty()) return@withContext false
    val req = Request.Builder().url("$FS/users/${uid(ctx)}")
      .header("Authorization", "Bearer $t").get().build()
    Net.http.newCall(req).execute().use { r ->
      if (r.code == 404) return@withContext false // nouveau compte : rien à tirer
      if (!r.isSuccessful) throw Exception("Firestore GET HTTP ${r.code}")
      val fields = JSONObject(r.body?.string() ?: "{}").optJSONObject("fields") ?: return@withContext false
      // radios du site -> radios APK (tolérant : ancien format objet = ignoré)
      val radiosJson = fields.optJSONObject("rp.radios")?.optString("stringValue") ?: "[]"
      val arr = try { JSONArray(radiosJson) } catch (_: Exception) { JSONArray() }
      val cloud = (0 until arr.length()).map { i ->
        val o = arr.getJSONObject(i)
        RadioRec(
          id = o.optString("id", "r${System.currentTimeMillis()}"),
          platform = o.optString("platform", "spotify"),
          label = o.optString("label", ""),
          name = o.optString("name", o.optString("label", "Radio")),
          animator = o.optString("animator", "Léa"),
          seedsJson = o.optJSONArray("seeds")?.toString() ?: "[]",
          createdAt = o.optLong("createdAt", System.currentTimeMillis()))
      }
      // fusion : cloud + locales absentes du cloud
      val local = Store.getRadios(ctx)
      val merged = (cloud + local.filter { l -> cloud.none { it.platform == l.platform && it.label == l.label } }).toMutableList()
      Store.prefs(ctx).edit().putString("radios", JSONArray(merged.map { r ->
        JSONObject().put("id", r.id).put("platform", r.platform).put("label", r.label)
          .put("name", r.name).put("animator", r.animator).put("seeds", r.seedsJson).put("createdAt", r.createdAt)
      }).toString()).apply()
      // token Spotify du site -> appli
      fields.optJSONObject("rp.spotify.token")?.optString("stringValue")?.let { raw ->
        try {
          val tj = JSONObject(raw)
          Store.spotifyToken = tj.optString("access")
          tj.optString("refresh").takeIf { it.isNotBlank() }?.let { Store.spotifyRefresh = it }
          Store.spotifyExp = tj.optLong("exp", 0)
        } catch (_: Exception) {}
      }
      // réglages antenne du site -> appli
      fun str(k: String) = fields.optJSONObject(k)?.optString("stringValue")
      str("rp.dj.engine")?.let { e ->
        Store.engine = when (e) { "browser" -> "system"; "gtranslate" -> "gtts"; "elevenlabs" -> "eleven"; else -> Store.engine }
      }
      str("rp.dj.enabled")?.let { Store.djEnabled = it == "1" }
      str("rp.dj.freq")?.toIntOrNull()?.let { Store.freq = it.coerceIn(1, 9) }
      str("rp.dj.jingles")?.let { Store.jingles = it == "1" }
      true
    }
  }

  // push avec anti-rebond (évite d'écraser le réseau à chaque like)
  private var lastPush = 0L
  suspend fun pushThrottled(ctx: Context) {
    val now = System.currentTimeMillis()
    if (now - lastPush < 5000) return
    lastPush = now
    push(ctx)
  }

  // pousse l'état local vers le cloud (commit REST = create-or-update)
  suspend fun push(ctx: Context) = withContext(Dispatchers.IO) {
    try {
      val t = ensureToken(ctx)
      if (t.isEmpty()) return@withContext
      val radios = Store.getRadios(ctx)
      val radiosArr = JSONArray(radios.map { r ->
        JSONObject()
          .put("id", r.id).put("platform", r.platform).put("label", r.label)
          .put("name", r.name).put("animator", r.animator)
          .put("seeds", JSONArray(Store.seedsFromJson(r.seedsJson).map { Store.trackToJson(it) }))
          .put("createdAt", r.createdAt)
      })
      val fields = JSONObject()
        .put("rp.radios", JSONObject().put("stringValue", radiosArr.toString()))
        .put("rp.dj.engine", JSONObject().put("stringValue",
          when (Store.engine) { "system" -> "browser"; "gtts" -> "gtranslate"; else -> "elevenlabs" }))
        .put("rp.dj.enabled", JSONObject().put("stringValue", if (Store.djEnabled) "1" else "0"))
        .put("rp.dj.freq", JSONObject().put("stringValue", Store.freq.toString()))
        .put("rp.dj.jingles", JSONObject().put("stringValue", if (Store.jingles) "1" else "0"))
        .put("updatedAt", JSONObject().put("integerValue", System.currentTimeMillis().toString()))
      if (Store.spotifyToken.isNotBlank()) {
        fields.put("rp.spotify.token", JSONObject().put("stringValue", JSONObject()
          .put("access", Store.spotifyToken).put("refresh", Store.spotifyRefresh).put("exp", Store.spotifyExp).toString()))
      }
      val body = JSONObject().put("writes", JSONArray().put(JSONObject().put("update", JSONObject()
        .put("name", docName(ctx)).put("fields", fields))))
      val req = Request.Builder().url("$FS:commit")
        .header("Authorization", "Bearer $t")
        .post(body.toString().toRequestBody("application/json".toMediaType())).build()
      Net.http.newCall(req).execute().use { /* on ignore les erreurs de push (retry au prochain changement) */ }
    } catch (_: Exception) {}
  }
}
