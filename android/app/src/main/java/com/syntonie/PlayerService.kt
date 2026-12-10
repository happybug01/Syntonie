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
import com.syntonie.store.Store
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.cancel
import com.syntonie.model.Track

// Service de lecture : ExoPlayer + MediaSession -> lecture en ARRIÈRE-PLAN (écran éteint),
// contrôles sur l'écran verrouillé / notification / Bluetooth / casque / Android Auto.
class PlayerService : MediaSessionService() {
  private var player: ExoPlayer? = null
  private var session: MediaSession? = null
  private var wakeLock: PowerManager.WakeLock? = null

  override fun onCreate() {
    super.onCreate()
    // Foreground immédiat : sinon le service est tué par le système avant d'avoir joué quoi que ce soit
    try {
      val ch = android.app.NotificationChannel("lecture", "Lecture en cours", android.app.NotificationManager.IMPORTANCE_LOW)
      (getSystemService(android.content.Context.NOTIFICATION_SERVICE) as android.app.NotificationManager).createNotificationChannel(ch)
      val notif = androidx.core.app.NotificationCompat.Builder(this, "lecture")
        .setSmallIcon(com.syntonie.R.mipmap.ic_launcher)
        .setContentTitle("Syntonie")
        .setContentText("Ta radio joue 📻")
        .setOngoing(true)
        .build()
      startForeground(1, notif)
    } catch (e: Exception) { }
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
      override fun onPlayerError(error: androidx.media3.common.PlaybackException) {
        // flux illisible (bot-block, 403, réseau) : on passe au morceau suivant au lieu de rester bloqué
        Controller.onEnded()
      }
    })
    Controller.attach(this, p)
    // minuterie de sommeil : vérifiée toutes les 10 s, arrête la lecture à l'échéance
    serviceScope.launch {
      while (true) {
        kotlinx.coroutines.delay(10000)
        val until = Store.sleepUntil
        if (until > 0 && System.currentTimeMillis() >= until) {
          Store.sleepUntil = 0
          p.playWhenReady = false
          Controller.onSleepEnd()
        }
      }
    }
  }
  private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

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

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int = START_STICKY

  override fun onDestroy() {
    serviceScope.cancel()
    setWake(false)
    session?.release(); session = null
    player?.release(); player = null
    Controller.detach()
    super.onDestroy()
  }

  companion object {
    fun playTrack(ctx: Context, track: Track, url: String, title: String, artist: String, art: String) {
      val intent = Intent(ctx, PlayerService::class.java)
      try {
        androidx.core.content.ContextCompat.startForegroundService(ctx, intent)
      } catch (e: Exception) { ctx.startService(intent) }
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
  var onSleepEnd: () -> Unit = {} // minuterie atteinte -> pause
  var radio: com.syntonie.radio.RadioController? = null

  private var pending: (() -> Unit)? = null
  fun attach(svc: PlayerService, p: ExoPlayer) {
    service = svc; player = p; ctx = svc
    pending?.invoke(); pending = null // morceau arrivé avant la création du service
  }
  fun detach() { service = null; player = null; pending = null }

  fun playTrack(track: Track, url: String, title: String, artist: String, art: String) {
    current = track; currentUrl = url
    val p = player
    if (p == null) { // service pas encore créé : on met en attente, il jouera dans attach()
      pending = { playTrack(track, url, title, artist, art) }
      return
    }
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
