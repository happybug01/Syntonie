package com.syntonie

import android.content.Context

/** Hub central : rafraîchit TOUS les widgets de l'app (synchro lecture / radios). */
object Widgets {
  fun refreshAll(ctx: Context?) {
    if (ctx == null) return
    NowPlayingWidget.refresh(ctx)
    RadioWidget.refresh(ctx)
    BigPlayerWidget.refresh(ctx)
    RadiosWidget.refresh(ctx)
  }
}
