package com.syntonie

import android.content.Intent
import android.os.Bundle
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

// "Partager → Syntonie" depuis n'importe quelle app (Spotify, YouTube, navigateur…)
class ShareActivity : AppCompatActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    setContentView(R.layout.activity_share)
    val text = intent.getStringExtra(Intent.EXTRA_TEXT) ?: ""
    if (text.isBlank()) { finish(); return }
    Toast.makeText(this, "📻 Création de ta radio depuis le partage…", Toast.LENGTH_SHORT).show()
    lifecycleScope.launch {
      try {
        val tracks = withContext(Dispatchers.IO) { com.syntonie.net.InputResolver.resolve(text) }
        if (tracks.isEmpty()) {
          Toast.makeText(this@ShareActivity, "Aucun morceau reconnu dans ce partage 😕", Toast.LENGTH_LONG).show()
          finish(); return@launch
        }
        RadioActivity.launch(this@ShareActivity, "partage", "Liens partagés", tracks, null, null)
      } catch (e: Exception) {
        Toast.makeText(this@ShareActivity, e.message, Toast.LENGTH_LONG).show()
      }
      finish()
    }
  }
}
