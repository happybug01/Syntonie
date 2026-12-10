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
import com.syntonie.net.Account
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
    b.btnAccount.setOnClickListener { showAccountDialog() }
    b.btnSpotify.setOnClickListener {
      if (Store.spotifyToken.isNotBlank()) showSpotifyPicker() else startSpotifyAuth()
    }
    b.btnGo.setOnClickListener { goFromInput() }
    b.btnDemo.setOnClickListener { launchDemo() }

    // compte déjà connecté -> synchro auto au démarrage (radios, Spotify, antenne)
    if (Account.hasSession(this)) {
      b.status.text = "☁️ Synchronisation du compte…"
      lifecycleScope.launch {
        try {
          if (Account.pull(this@MainActivity)) {
            refreshRadios()
            b.status.text = "☁️ Compte synchronisé ✔ ${Account.email(this@MainActivity)}"
          }
        } catch (e: Exception) { b.status.text = "Synchro : ${e.message}" }
      }
    }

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
    b.radiosEmpty.visibility = if (radios.isEmpty()) android.view.View.VISIBLE else android.view.View.GONE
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
        showSpotifyPicker()
      } catch (e: Exception) {
        b.status.text = "Spotify : ${e.message}"
      }
    }
  }

  // ---------- compte Syntonie (même compte que le site) ----------
  private fun showAccountDialog() {
    val ctx = this
    if (Account.hasSession(ctx)) {
      android.app.AlertDialog.Builder(ctx)
        .setTitle("👤 Compte Syntonie")
        .setMessage("Connecté : ${Account.email(ctx)}\n\nTes radios, ta connexion Spotify et tes réglages d'antenne sont synchronisés avec le site web — change d'appareil, tout revient.")
        .setPositiveButton("Resynchroniser") { _, _ ->
          lifecycleScope.launch {
            try {
              Account.pull(ctx); refreshRadios()
              b.status.text = "☁️ Synchronisé ✔"
            } catch (e: Exception) { b.status.text = "Synchro : ${e.message}" }
          }
        }
        .setNegativeButton("Se déconnecter") { _, _ ->
          Account.signOut(ctx)
          b.status.text = "Compte déconnecté — mode local"
        }
        .show()
      return
    }
    val form = android.widget.LinearLayout(ctx).apply {
      orientation = android.widget.LinearLayout.VERTICAL
      setPadding(48, 24, 48, 0)
    }
    val email = android.widget.EditText(ctx).apply { hint = "E-mail"; inputType = android.text.InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS }
    val pass = android.widget.EditText(ctx).apply { hint = "Mot de passe (6+ caractères)"; inputType = android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD }
    form.addView(email); form.addView(pass)
    android.app.AlertDialog.Builder(ctx)
      .setTitle("👤 Compte Syntonie")
      .setMessage("Même compte que sur le site : radios, Spotify et antenne suivent sur tous tes appareils.")
      .setView(form)
      .setPositiveButton("Se connecter") { _, _ ->
        val e = email.text.toString().trim(); val pw = pass.text.toString()
        if (e.isBlank() || pw.length < 6) { b.status.text = "E-mail + mot de passe (6+ caractères) requis"; return@setPositiveButton }
        b.status.text = "Connexion…"
        lifecycleScope.launch {
          try {
            Account.signIn(ctx, e, pw)
            Account.pull(ctx)
            refreshRadios()
            b.status.text = "☁️ Connecté ✔ ${Account.email(ctx)} — synchronisé avec le site"
          } catch (ex: Exception) {
            b.status.text = "Connexion : ${ex.message}"
          }
        }
      }
      .setNegativeButton("Créer un compte") { _, _ ->
        val e = email.text.toString().trim(); val pw = pass.text.toString()
        if (e.isBlank() || pw.length < 6) { b.status.text = "E-mail + mot de passe (6+ caractères) requis"; return@setNegativeButton }
        b.status.text = "Création du compte…"
        lifecycleScope.launch {
          try {
            Account.signUp(ctx, e, pw)
            Account.push(ctx) // premier appareil : on pousse l'état local
            b.status.text = "☁️ Compte créé ✔ ${Account.email(ctx)}"
          } catch (ex: Exception) {
            b.status.text = "Création : ${ex.message}"
          }
        }
      }
      .show()
  }

  // ---------- picker Spotify : multi-playlists + titres likés ----------
  private fun showSpotifyPicker() {
    b.status.text = "Chargement de tes playlists Spotify…"
    lifecycleScope.launch {
      try {
        val me = withContext(Dispatchers.IO) { Net.spotifyApi(Store.spotifyToken, "/me/playlists?limit=50") }
        val items = me.optJSONArray("items") ?: throw Exception("Aucune playlist")
        val ids = (0 until items.length()).map { items.getJSONObject(it).getString("id") }
        val names = (0 until items.length()).map {
          items.getJSONObject(it).optString("name") + "  (" + items.getJSONObject(it).optJSONObject("tracks")?.optInt("total", 0) + ")"
        }
        val all = listOf("♥ Mes titres likés Spotify") + names
        val checked = BooleanArray(all.size) { false }
        android.app.AlertDialog.Builder(this@MainActivity)
          .setTitle("Coche une ou plusieurs playlists → chacune devient une radio")
          .setMultiChoiceItems(all.toTypedArray(), checked) { _, which, isChecked -> checked[which] = isChecked }
          .setPositiveButton("🎛️ Créer les radios ▶") { _, _ ->
            val sel = all.indices.filter { checked[it] }
            if (sel.isEmpty()) { b.status.text = "Aucune playlist cochée"; return@setPositiveButton }
            sel.forEachIndexed { i, which ->
              if (which == 0) loadLikedTracks(launch = i == 0)
              else createRadioFromPlaylist(ids[which - 1], all[which].substringBefore("  ("), launch = i == 0)
            }
          }
          .setNegativeButton("Annuler", null)
          .show()
        b.status.text = ""
      } catch (e: Exception) {
        b.status.text = "Spotify : ${e.message}"
      }
    }
  }

  private fun loadLikedTracks(launch: Boolean) {
    b.status.text = "Récupération de tes titres likés…"
    lifecycleScope.launch {
      try {
        val tracks = mutableListOf<Track>()
        var url: String? = "/me/tracks?limit=50"
        while (url != null && tracks.size < 500) {
          val r = withContext(Dispatchers.IO) { Net.spotifyApi(Store.spotifyToken, url!!) }
          val items = r.optJSONArray("items") ?: break
          for (i in 0 until items.length()) {
            val t = items.getJSONObject(i).optJSONObject("track") ?: continue
            if (t.has("id")) tracks.add(Net.spotifyNormalize(t))
          }
          url = if (r.isNull("next")) null else r.getString("next")
        }
        if (tracks.isEmpty()) throw Exception("Aucun titre liké trouvé")
        saveOrLaunch("spotify", "♥ Mes titres likés", "Radio Cœur ❤️", tracks, launch)
      } catch (e: Exception) {
        b.status.text = "Titres likés : ${e.message}"
      }
    }
  }

  private fun createRadioFromPlaylist(id: String, name: String, launch: Boolean) {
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
        saveOrLaunch("spotify", name, null, tracks, launch)
      } catch (e: Exception) {
        b.status.text = "Erreur playlist : ${e.message}"
      }
    }
  }

  private fun saveOrLaunch(platform: String, label: String, name: String?, tracks: List<Track>, launch: Boolean) {
    Store.saveRadio(this, RadioRec(
      id = "r" + System.currentTimeMillis() + label.hashCode(), platform = platform, label = label,
      name = name ?: "Radio " + label.take(20), animator = "Léa",
      seedsJson = Store.seedsToJson(tracks), createdAt = System.currentTimeMillis()))
    lifecycleScope.launch { Account.pushThrottled(this@MainActivity) }
    refreshRadios()
    if (launch) RadioActivity.launch(this, platform, label, tracks, name, null)
    else b.status.text = "✅ Radio « ${name ?: label} » ajoutée à « Mes radios »"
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
    lifecycleScope.launch { Account.pushThrottled(this@MainActivity) } // synchro compte
    refreshRadios()
    RadioActivity.launch(this, platform, label, tracks, name, animator)
  }
}
