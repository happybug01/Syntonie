package com.syntonie.ui

import android.graphics.BitmapFactory
import android.widget.ImageView
import com.syntonie.net.Net
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

object ImageLoader {
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
  private val cache = HashMap<String, android.graphics.Bitmap>()
  fun load(url: String, into: ImageView) {
    if (url.isBlank()) return
    cache[url]?.let { into.setImageBitmap(it); return }
    scope.launch {
      try {
        val bmp = withContext(Dispatchers.IO) {
          val bytes = Net.getBytes(url)
          BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
        }
        if (bmp != null) { cache[url] = bmp; into.setImageBitmap(bmp) }
      } catch (e: Exception) { }
    }
  }
}
