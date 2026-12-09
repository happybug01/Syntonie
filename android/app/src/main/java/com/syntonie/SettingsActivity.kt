package com.syntonie

import android.os.Bundle
import android.widget.ArrayAdapter
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import com.syntonie.databinding.ActivitySettingsBinding
import com.syntonie.store.Store
import com.syntonie.voice.Voice

class SettingsActivity : AppCompatActivity() {
  private lateinit var b: ActivitySettingsBinding
  private lateinit var voice: Voice

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    b = ActivitySettingsBinding.inflate(layoutInflater)
    setContentView(b.root)
    voice = Voice(this)
    voice.init()

    when (Store.engine) {
      "gtts" -> b.engGtts.isChecked = true
      "eleven" -> b.engEleven.isChecked = true
      else -> b.engSystem.isChecked = true
    }
    b.elevenKey.setText(Store.elevenKey)
    b.jinglesCheck.isChecked = Store.jingles
    b.djEnabled.isChecked = Store.djEnabled
    b.freqSpinner.adapter = ArrayAdapter(this, android.R.layout.simple_spinner_dropdown_item,
      listOf("Chaque morceau", "1 sur 2", "1 sur 3"))
    b.freqSpinner.setSelection((Store.freq - 1).coerceIn(0, 2))

    b.btnSave.setOnClickListener {
      Store.engine = when (b.engineGroup.checkedRadioButtonId) {
        R.id.engGtts -> "gtts"
        R.id.engEleven -> "eleven"
        else -> "system"
      }
      Store.elevenKey = b.elevenKey.text.toString().trim()
      Store.jingles = b.jinglesCheck.isChecked
      Store.djEnabled = b.djEnabled.isChecked
      Store.freq = b.freqSpinner.selectedItemPosition + 1
      voice.init()
      b.setStatus.text = "Enregistré ✔"
      Toast.makeText(this, "Réglages enregistrés ✔", Toast.LENGTH_SHORT).show()
    }
    b.btnTest.setOnClickListener {
      b.setStatus.text = "🔊 Test de la voix…"
      voice.speak("Bonjour ! Vous écoutez ta radio personnelle. Ici, zéro publicité — que de la musique !") {
        runOnUiThread { b.setStatus.text = "Voix OK ✔" }
      }
    }
  }
}
