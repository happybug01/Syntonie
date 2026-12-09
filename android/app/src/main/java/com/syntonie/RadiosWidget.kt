package com.syntonie

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import android.widget.RemoteViewsService
import com.syntonie.model.RadioRec
import com.syntonie.store.Store

/** Widget 4×3 « Mes radios » : liste des radios enregistrées, tap -> lance la radio dans l'app. */
class RadiosWidget : AppWidgetProvider() {
  override fun onUpdate(ctx: Context, mgr: AppWidgetManager, ids: IntArray) {
    for (id in ids) {
      val v = RemoteViews(ctx.packageName, R.layout.widget_radios)
      v.setRemoteAdapter(R.id.wList, Intent(ctx, RadiosWidgetService::class.java))
      v.setEmptyView(R.id.wList, R.id.wEmpty)
      val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
      v.setPendingIntentTemplate(R.id.wList, PendingIntent.getActivity(ctx, 30, Intent(ctx, MainActivity::class.java).setAction("com.syntonie.WIDGET_OPEN_RADIO"), flags))
      mgr.updateAppWidget(id, v)
    }
    mgr.notifyAppWidgetViewDataChanged(ids, R.id.wList)
  }

  companion object {
    fun refresh(ctx: Context?) {
      if (ctx == null) return
      val mgr = AppWidgetManager.getInstance(ctx)
      val ids = mgr.getAppWidgetIds(ComponentName(ctx, RadiosWidget::class.java))
      if (ids.isNotEmpty()) {
        onUpdateStatic(ctx, mgr, ids)
      }
    }
    private fun onUpdateStatic(ctx: Context, mgr: AppWidgetManager, ids: IntArray) {
      val provider = RadiosWidget()
      provider.onUpdate(ctx, mgr, ids)
    }
  }
}

class RadiosWidgetService : RemoteViewsService() {
  override fun onGetViewFactory(intent: Intent): RemoteViewsFactory = Factory(this)

  class Factory(private val ctx: Context) : RemoteViewsService.RemoteViewsFactory {
    private var items: List<RadioRec> = emptyList()
    override fun onCreate() { reload() }
    override fun onDataSetChanged() { reload() }
    private fun reload() { items = Store.getRadios(ctx) }
    override fun onDestroy() {}
    override fun getCount() = items.size
    override fun getViewAt(i: Int): RemoteViews {
      val r = items[i]
      val v = RemoteViews(ctx.packageName, R.layout.item_widget_radio)
      v.setTextViewText(R.id.rowName, r.name)
      v.setTextViewText(R.id.rowMeta, "${r.platform} · animée par ${r.animator} 🎙️ · ${Store.seedsFromJson(r.seedsJson).size} morceaux")
      val fill = Intent().putExtra("radioId", r.id)
      v.setOnClickFillInIntent(R.id.rowName, fill)
      v.setOnClickFillInIntent(R.id.rowMeta, fill)
      return v
    }
    override fun getLoadingView(): RemoteViews? = null
    override fun getViewTypeCount() = 1
    override fun getItemId(i: Int) = items[i].id.hashCode().toLong()
    override fun hasStableIds() = true
  }
}
