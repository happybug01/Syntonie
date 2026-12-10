package com.syntonie

import android.content.Intent
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService

// Tuile de réglages rapides : lecture / pause + morceau suivant depuis la barre de notifications
class PlayTileService : TileService() {
  override fun onStartListening() {
    super.onStartListening()
    refresh()
  }

  private fun refresh() {
    val t = qsTile ?: return
    val playing = Controller.isPlaying()
    t.state = if (playing) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
    t.label = if (playing) "Syntonie · en lecture" else "Syntonie · en pause"
    t.updateTile()
  }

  override fun onClick() {
    super.onClick()
    if (Controller.isPlaying()) {
      Controller.pause()
    } else {
      // pas de lecture en cours : ouvrir l'app (ou reprendre la dernière radio)
      val radio = Controller.radio
      if (radio != null && radio.current != null) {
        val intent = Intent(this, PlayerService::class.java)
        androidx.core.content.ContextCompat.startForegroundService(this, intent)
        Controller.toggle()
      } else {
        val launch = packageManager.getLaunchIntentForPackage(packageName)
        launch?.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (launch != null) startActivityAndCollapse(launch)
      }
    }
    Widgets.refreshAll(this)
    refresh()
  }
}
