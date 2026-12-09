package com.syntonie

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import com.syntonie.ui.ImageLoader

/** Widget 4×2 « now playing » : pochette arrondie, nom de la radio, titre/artiste, lecture + suivant. */
class NowPlayingWidget : AppWidgetProvider() {
  override fun onUpdate(ctx: Context, mgr: AppWidgetManager, ids: IntArray) {
    for (id in ids) refresh(ctx, mgr, id)
  }

  companion object {
    fun refresh(ctx: Context?) {
      if (ctx == null) return
      val mgr = AppWidgetManager.getInstance(ctx)
      for (id in mgr.getAppWidgetIds(ComponentName(ctx, NowPlayingWidget::class.java))) refresh(ctx, mgr, id)
    }

    private fun refresh(ctx: Context, mgr: AppWidgetManager, id: Int) {
      val v = RemoteViews(ctx.packageName, R.layout.widget_nowplaying)
      val t = Controller.current
      val playing = Controller.isPlaying()
      v.setTextViewText(R.id.wRadio, if (t != null) (Controller.radioName.ifBlank { "SYNTONIE" } + " · EN DIRECT") else "SYNTONIE")
      v.setTextViewText(R.id.wTitle, t?.title ?: "Syntonie")
      v.setTextViewText(R.id.wArtist, if (t != null) "${t.artist} · ${Controller.radioName}" else "ta radio perso — touche pour écouter")
      v.setImageViewResource(R.id.wPlay, if (playing) R.drawable.ic_pause else R.drawable.ic_play)

      // pochette : bitmap en cache si dispo, sinon placeholder dégradé + préchargement async
      val art = t?.albumArt ?: ""
      val bmp = if (art.startsWith("http")) ImageLoader.cached(art) else null
      if (bmp != null) v.setImageViewBitmap(R.id.wArt, bmp) else v.setImageViewResource(R.id.wArt, R.drawable.widget_art_bg)
      if (bmp == null && art.startsWith("http")) {
        ImageLoader.preload(art) { refresh(ctx) }
      }

      val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
      v.setOnClickPendingIntent(R.id.wPlay, PendingIntent.getActivity(ctx, 1, Intent(ctx, MainActivity::class.java).setAction("com.syntonie.WIDGET_PLAY"), flags))
      v.setOnClickPendingIntent(R.id.wSkip, PendingIntent.getActivity(ctx, 2, Intent(ctx, MainActivity::class.java).setAction("com.syntonie.WIDGET_SKIP"), flags))
      // tout le widget ouvre l'app
      v.setOnClickPendingIntent(R.id.wArt, PendingIntent.getActivity(ctx, 3, Intent(ctx, MainActivity::class.java).setAction("com.syntonie.WIDGET_OPEN"), flags))
      v.setOnClickPendingIntent(R.id.wTitle, PendingIntent.getActivity(ctx, 3, Intent(ctx, MainActivity::class.java).setAction("com.syntonie.WIDGET_OPEN"), flags))
      v.setOnClickPendingIntent(R.id.wArtist, PendingIntent.getActivity(ctx, 3, Intent(ctx, MainActivity::class.java).setAction("com.syntonie.WIDGET_OPEN"), flags))
      v.setOnClickPendingIntent(R.id.wRadio, PendingIntent.getActivity(ctx, 3, Intent(ctx, MainActivity::class.java).setAction("com.syntonie.WIDGET_OPEN"), flags))
      mgr.updateAppWidget(id, v)
    }
  }
}
