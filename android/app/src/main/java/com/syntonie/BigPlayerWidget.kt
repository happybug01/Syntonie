package com.syntonie

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import com.syntonie.store.Store
import com.syntonie.ui.ImageLoader

/** Widget 4×3 « grand lecteur » : grosse pochette + ❤️ lecture ▶ suivant. */
class BigPlayerWidget : AppWidgetProvider() {
  override fun onUpdate(ctx: Context, mgr: AppWidgetManager, ids: IntArray) {
    for (id in ids) refresh(ctx, mgr, id)
  }

  companion object {
    fun refresh(ctx: Context?) {
      if (ctx == null) return
      val mgr = AppWidgetManager.getInstance(ctx)
      for (id in mgr.getAppWidgetIds(ComponentName(ctx, BigPlayerWidget::class.java))) refresh(ctx, mgr, id)
    }

    private fun refresh(ctx: Context, mgr: AppWidgetManager, id: Int) {
      val v = RemoteViews(ctx.packageName, R.layout.widget_player_big)
      val t = Controller.current
      val playing = Controller.isPlaying()
      v.setTextViewText(R.id.wRadio, if (t != null) (Controller.radioName.ifBlank { "SYNTONIE" } + " · EN DIRECT") else "SYNTONIE")
      v.setTextViewText(R.id.wTitle, t?.title ?: "Syntonie")
      v.setTextViewText(R.id.wArtist, if (t != null) "${t.artist} · ${Controller.radioName}" else "ta radio perso — touche ▶")
      v.setImageViewResource(R.id.wPlay, if (playing) R.drawable.ic_pause else R.drawable.ic_play)
      v.setImageViewResource(R.id.wLike, if (t != null && Store.isLiked(ctx, t.id)) R.drawable.ic_heart_filled else R.drawable.ic_heart)

      val art = t?.albumArt ?: ""
      val bmp = if (art.startsWith("http")) ImageLoader.cached(art) else null
      if (bmp != null) v.setImageViewBitmap(R.id.wArt, bmp) else v.setImageViewResource(R.id.wArt, R.drawable.widget_art_bg)
      if (bmp == null && art.startsWith("http")) ImageLoader.preload(art) { refresh(ctx) }

      val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
      fun act(action: String, req: Int) = PendingIntent.getActivity(ctx, req, Intent(ctx, MainActivity::class.java).setAction(action), flags)
      v.setOnClickPendingIntent(R.id.wPlay, act("com.syntonie.WIDGET_PLAY", 21))
      v.setOnClickPendingIntent(R.id.wSkip, act("com.syntonie.WIDGET_SKIP", 22))
      v.setOnClickPendingIntent(R.id.wLike, act("com.syntonie.WIDGET_LIKE", 23))
      v.setOnClickPendingIntent(R.id.wArt, act("com.syntonie.WIDGET_OPEN", 24))
      mgr.updateAppWidget(id, v)
    }
  }
}
