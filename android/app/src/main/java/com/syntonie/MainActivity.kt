package com.syntonie

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.browser.customtabs.CustomTabsIntent
import androidx.lifecycle.lifecycleScope
import androidx.recyclerview.widget.LinearLayoutManager
import com.syntonie.databinding.ActivityMainBinding
import com.syntonie.model.RadioRec
import com.syntonie.model.Track
import com.syntonie.net.Net
import com.syntonie.store.Store
import com.syntonie.ui.RadioAdapter
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.security.MessageDigest
import java.security.SecureRandom

class MainActivity : AppCompatActivity() {
  private lateinit var b: ActivityMainBinding
  private var pkceVerifier = ""
  private val REDIRECT = "syntonie://callback"

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    b = ActivityMainBinding.inflate(layoutInflater)
    setContentView(b.root)
    refreshRadios()

    b.btnAntenne.setOnClickListener { startActivity(Intent(this, SettingsActivity::class.java)) }
    b.btnSpotify.setOnClickListener { startSpotifyAuth() }
    b.btnGo.setOnClickListener { goFromInput() }
    b.btnDemo.setOnClickListener { launchDemo() }

    // actions des widgets écran d'accueil
    when (intent?.action) {
      "com.syntonie.WIDGET_PLAY" -> { Controller.toggle(); Widgets.refreshAll(this) }
      "com.syntonie.WIDGET_SKIP" -> { Controller.radio?.voice?.stop(); Controller.radio?.skip(); Widgets.refreshAll(this) }
      "com.syntonie.WIDGET_LIKE" -> { Controller.radio?.like(); Widgets.refreshAll(this) }
      "com.syntonie.WIDGET_OPEN_RADIO" -> {
        val id = intent.getStringExtra("radioId")
        val rec = id?.let { rid -> Store.getRadios(this).firstOrNull { it.id == rid } }
        if (rec != null) {
          RadioActivity.launch(this, rec.platform, rec.label, Store.seedsFromJson(rec.seedsJson), rec.name, rec.animator)
        }
        Widgets.refreshAll(this)
      }
    }

    // retour OAuth Spotify
    intent?.data?.let { uri ->
      if (uri.scheme == "syntonie" && uri.host == "callback") handleSpotifyCallback(uri)
    }
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    intent.data?.let { if (it.scheme == "syntonie" && it.host == "callback") handleSpotifyCallback(it) }
  }

  private fun refreshRadios() {
    Widgets.refreshAll(this)
    val radios = Store.getRadios(this)
    b.radiosList.layoutManager = LinearLayoutManager(this)
    b.radiosList.adapter = RadioAdapter(radios) { rec ->
      val tracks = Store.seedsFromJson(rec.seedsJson)
      RadioActivity.launch(this, rec.platform, rec.label, tracks, rec.name, rec.animator)
    }
  }

  // ---------- Spotify OAuth PKCE via Custom Tab ----------
  private fun startSpotifyAuth() {
    val verifier = ByteArray(64).also { SecureRandom().nextBytes(it) }
      .let { Base64.encodeToString(it, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP) }
    pkceVerifier = verifier
    val challenge = Base64.encodeToString(
      MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray()),
      Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
    val state = ByteArray(16).also { SecureRandom().nextBytes(it) }
      .let { Base64.encodeToString(it, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP) }
    val scopes = "user-read-email user-library-read playlist-read-private playlist-read-collaborative"
    val url = "https://accounts.spotify.com/authorize?response_type=code" +
      "&client_id=${Net.SPOTIFY_CLIENT_ID}&scope=${Uri.encode(scopes)}" +
      "&redirect_uri=${Uri.encode(REDIRECT)}&state=$state" +
      "&code_challenge=$challenge&code_challenge_method=S256&show_dialog=true"
    CustomTabsIntent.Builder().build().launchUrl(this, Uri.parse(url))
  }

  private fun handleSpotifyCallback(uri: Uri) {
    val code = uri.getQueryParameter("code") ?: return
    b.status.text = "Connexion Spotify…"
    lifecycleScope.launch {
      try {
        val tok = withContext(Dispatchers.IO) { Net.spotifyExchangeCode(Net.SPOTIFY_CLIENT_ID, code, REDIRECT, pkceVerifier) }
        Store.spotifyToken = tok.getString("access_token")
        tok.optString("refresh_token").takeIf { it.isNotBlank() }?.let { Store.spotifyRefresh = it }
        Store.spotifyExp = System.currentTimeMillis() + tok.optLong("expires_in", 3600) * 1000 - 60000
        b.status.text = "Spotify connecté ✔ chargement de tes playlists…"
        val me = withContext(Dispatchers.IO) { Net.spotifyApi(Store.spotifyToken, "/me/playlists?limit=50") }
        val items = me.optJSONArray("items") ?: throw Exception("Aucune playlist")
        val names = (0 until items.length()).map { items.getJSONObject(it).optString("name") + "  (" + items.getJSONObject(it).optJSONObject("tracks")?.optInt("total", 0) + ")" }
        // dialog simple : choix de la playlist
        android.app.AlertDialog.Builder(this@MainActivity)
          .setTitle("Tes playlists Spotify — choisis-en une")
          .setItems(names.toTypedArray()) { _, which ->
            val id = items.getJSONObject(which).getString("id")
            val name = items.getJSONObject(which).optString("name")
            loadSpotifyPlaylist(id, name)
          }.show()
      } catch (e: Exception) {
        b.status.text = "Spotify : ${e.message}"
      }
    }
  }

  private fun loadSpotifyPlaylist(id: String, name: String) {
    b.status.text = "Analyse de « $name »…"
    lifecycleScope.launch {
      try {
        val tracks = mutableListOf<Track>()
        var url: String? = "/playlists/$id/tracks?limit=100&fields=items(track(id,name,uri,preview_url,duration_ms,popularity,artists(id,name),album(name,images,release_date))),next"
        while (url != null && tracks.size < 500) {
          val r = withContext(Dispatchers.IO) { Net.spotifyApi(Store.spotifyToken, url!!) }
          val items = r.optJSONArray("items") ?: break
          for (i in 0 until items.length()) {
            val t = items.getJSONObject(i).optJSONObject("track") ?: continue
            if (!t.has("id")) continue
            tracks.add(Net.spotifyNormalize(t))
          }
          url = if (r.isNull("next")) null else r.getString("next")
        }
        if (tracks.isEmpty()) throw Exception("Playlist vide")
        startRadio("spotify", name, tracks, null, null)
      } catch (e: Exception) {
        b.status.text = "Erreur playlist : ${e.message}"
      }
    }
  }

  // ---------- entrée texte : liens ou liste ----------
  private fun goFromInput() {
    val v = b.inputLink.text.toString().trim()
    if (v.isBlank()) return
    b.status.text = "Analyse…"
    lifecycleScope.launch {
      try {
        val tracks = withContext(Dispatchers.IO) { com.syntonie.net.InputResolver.resolve(v) }
        if (tracks.isEmpty()) { b.status.text = "Aucun morceau reconnu 😕"; return@launch }
        startRadio("link", "Liens partagés", tracks, null, null)
      } catch (e: Exception) {
        b.status.text = e.message
      }
    }
  }

  private fun launchDemo() {
    b.status.text = "Résolution de la démo…"
    lifecycleScope.launch {
      val demo = listOf(
        "Daft Punk - One More Time", "Phoenix - Lisztomania", "Stromae - Alors on danse",
        "Justice - D.A.N.C.E.", "Angèle - Balance ton quoi", "Orelsan - Basique",
        "The Weeknd - Blinding Lights", "Dua Lipa - Levitating", "Queen - Don't Stop Me Now",
        "Nirvana - Smells Like Teen Spirit", "Amy Winehouse - Rehab", "Édith Piaf - La Vie en rose"
      )
      val tracks = mutableListOf<Track>()
      withContext(Dispatchers.IO) {
        for (l in demo) {
          val parts = l.split(" - ")
          val hit = Net.dzSearchTrack("artist:\"${parts[0]}\" track:\"${parts[1]}\"", 3).firstOrNull() ?: Net.dzSearchTrack(l, 3).firstOrNull()
          if (hit != null) tracks.add(hit)
        }
      }
      if (tracks.isEmpty()) { b.status.text = "Démo indisponible pour l'instant 😕"; return@launch }
      startRadio("demo", "Démo", tracks, null, null)
    }
  }

  private fun startRadio(platform: String, label: String, tracks: List<Track>, name: String?, animator: String?) {
    Store.saveRadio(this, RadioRec(
      id = "r" + System.currentTimeMillis(), platform = platform, label = label,
      name = name ?: "Radio " + label.take(20), animator = animator ?: "Léa",
      seedsJson = Store.seedsToJson(tracks), createdAt = System.currentTimeMillis()))
    refreshRadios()
    RadioActivity.launch(this, platform, label, tracks, name, animator)
  }
}
