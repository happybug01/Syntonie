package com.syntonie

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import com.syntonie.ui.ImageLoader

class NowPlayingWidget : AppWidgetProvider() {
  override fun onUpdate(ctx: Context, mgr: AppWidgetManager, ids: IntArray) {
    for (id in ids) refresh(ctx, mgr, id)
  }

  companion object {
    fun refresh(ctx: Context?) {
      if (ctx == null) return
      val mgr = AppWidgetManager.getInstance(ctx)
      val ids = mgr.getAppWidgetIds(ComponentName(ctx, NowPlayingWidget::class.java))
      for (id in ids) refresh(ctx, mgr, id)
    }
    private fun refresh(ctx: Context, mgr: AppWidgetManager, id: Int) {
      val v = RemoteViews(ctx.packageName, R.layout.widget_nowplaying)
      val t = Controller.current
      v.setTextViewText(R.id.wTitle, t?.title ?: "Syntonie")
      v.setTextViewText(R.id.wArtist, if (t != null) t.artist + " · " + Controller.radioName else "ta radio perso")
      v.setTextViewText(R.id.wPlay, if (Controller.isPlaying()) "⏸" else "▶")
      // boutons -> MainActivity qui forward vers le contrôleur
      val playI = Intent(ctx, MainActivity::class.java).setAction("com.syntonie.WIDGET_PLAY")
      val skipI = Intent(ctx, MainActivity::class.java).setAction("com.syntonie.WIDGET_SKIP")
      val openI = Intent(ctx, MainActivity::class.java).setAction("com.syntonie.WIDGET_OPEN")
      v.setOnClickPendingIntent(R.id.wPlay, PendingIntent.getActivity(ctx, 1, playI, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
      v.setOnClickPendingIntent(R.id.wSkip, PendingIntent.getActivity(ctx, 2, skipI, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
      v.setOnClickPendingIntent(R.id.wTitle, PendingIntent.getActivity(ctx, 3, openI, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
      mgr.updateAppWidget(id, v)
    }
  }
}
