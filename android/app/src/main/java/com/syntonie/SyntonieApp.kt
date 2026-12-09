package com.syntonie

import android.app.Application
import com.syntonie.store.Store

class SyntonieApp : Application() {
  override fun onCreate() {
    super.onCreate()
    Store.init(this)
  }
}
