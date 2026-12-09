package com.syntonie

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews

/** Mini widget 2×1 minimaliste : un seul bouton lecture/pause pour ta radio. */
class RadioWidget : AppWidgetProvider() {
  override fun onUpdate(ctx: Context, mgr: AppWidgetManager, ids: IntArray) {
    for (id in ids) refresh(ctx, mgr, id)
  }

  companion object {
    fun refresh(ctx: Context?) {
      if (ctx == null) return
      val mgr = AppWidgetManager.getInstance(ctx)
      for (id in mgr.getAppWidgetIds(ComponentName(ctx, RadioWidget::class.java))) refresh(ctx, mgr, id)
    }

    private fun refresh(ctx: Context, mgr: AppWidgetManager, id: Int) {
      val v = RemoteViews(ctx.packageName, R.layout.widget_radio)
      val playing = Controller.isPlaying()
      val t = Controller.current
      v.setImageViewResource(R.id.wPlay, if (playing) R.drawable.ic_pause else R.drawable.ic_play)
      v.setTextViewText(R.id.wState, if (t != null) "${Controller.radioName} · ${t.title}" else if (Controller.radio != null) "ta radio est prête ▶" else "ta radio perso")
      val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
      v.setOnClickPendingIntent(R.id.wPlay, PendingIntent.getActivity(ctx, 10, Intent(ctx, MainActivity::class.java).setAction("com.syntonie.WIDGET_PLAY"), flags))
      mgr.updateAppWidget(id, v)
    }
  }
}
