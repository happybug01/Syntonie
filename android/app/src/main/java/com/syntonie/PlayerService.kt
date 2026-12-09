package com.syntonie

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.PowerManager
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import com.syntonie.model.Track

// Service de lecture : ExoPlayer + MediaSession -> lecture en ARRIÈRE-PLAN (écran éteint),
// contrôles sur l'écran verrouillé / notification / Bluetooth / casque / Android Auto.
class PlayerService : MediaSessionService() {
  private var player: ExoPlayer? = null
  private var session: MediaSession? = null
  private var wakeLock: PowerManager.WakeLock? = null

  override fun onCreate() {
    super.onCreate()
    val p = ExoPlayer.Builder(this).build()
    player = p
    session = MediaSession.Builder(this, p).build()
    p.addListener(object : Player.Listener {
      override fun onIsPlayingChanged(isPlaying: Boolean) {
        setWake(isPlaying)
        Controller.onPlayState(isPlaying)
        Widgets.refreshAll(this@PlayerService)
      }
      override fun onMediaItemTransition(item: MediaItem?, reason: Int) {
        Controller.onTrackChanged()
        Widgets.refreshAll(this@PlayerService)
      }
      override fun onPlaybackStateChanged(state: Int) {
        if (state == Player.STATE_ENDED) Controller.onEnded()
      }
    })
    Controller.attach(this, p)
  }

  private fun setWake(on: Boolean) {
    try {
      if (on) {
        if (wakeLock == null) {
          val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
          wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "syntonie:play")
        }
        if (!wakeLock!!.isHeld) wakeLock!!.acquire(10 * 60 * 1000L)
      } else if (wakeLock?.isHeld == true) wakeLock!!.release()
    } catch (e: Exception) { }
  }

  override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? = session

  override fun onDestroy() {
    setWake(false)
    session?.release(); session = null
    player?.release(); player = null
    Controller.detach()
    super.onDestroy()
  }

  companion object {
    fun playTrack(ctx: Context, track: Track, url: String, title: String, artist: String, art: String) {
      val intent = Intent(ctx, PlayerService::class.java)
      ctx.startService(intent)
      Controller.playTrack(track, url, title, artist, art)
    }
  }
}

// Contrôleur global : pont entre le service, les activités et le widget.
object Controller {
  var ctx: Context? = null
  var player: ExoPlayer? = null
  var service: PlayerService? = null
  var current: Track? = null
  var currentUrl: String = ""
  var radioName: String = "Syntonie"
  var animator: String = ""
  var onTrackChanged: () -> Unit = {}
  var onPlayState: (Boolean) -> Unit = {}
  var onEnded: () -> Unit = {}
  var radio: com.syntonie.radio.RadioController? = null

  fun attach(svc: PlayerService, p: ExoPlayer) { service = svc; player = p; ctx = svc }
  fun detach() { service = null; player = null }

  fun playTrack(track: Track, url: String, title: String, artist: String, art: String) {
    current = track; currentUrl = url
    val p = player ?: return
    val artUri = if (art.startsWith("http")) android.net.Uri.parse(art)
      else android.net.Uri.parse("android.resource://com.syntonie/${com.syntonie.R.mipmap.ic_launcher}")
    val meta = MediaMetadata.Builder()
      .setTitle(title).setArtist(artist).setAlbumTitle(radioName)
      .setArtworkUri(artUri)
      .build()
    p.setMediaItem(MediaItem.Builder().setUri(url).setMediaMetadata(meta).build())
    p.prepare()
    p.playWhenReady = true
    Widgets.refreshAll(ctx)
  }

  fun toggle() { val p = player ?: return; if (p.isPlaying) p.pause() else p.play() }
  fun pause() { player?.pause() }
  fun seekTo(ms: Long) { player?.seekTo(ms) }
  fun positionMs() = player?.currentPosition ?: 0
  fun durationMs() = player?.duration?.takeIf { it > 0 } ?: current?.durationMs ?: 0
  fun isPlaying() = player?.isPlaying ?: false
}
