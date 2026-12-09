package com.syntonie

import android.app.Application
import com.syntonie.store.Store
import com.syntonie.update.Updater

class SyntonieApp : Application() {
  override fun onCreate() {
    super.onCreate()
    Store.init(this)
    // supprime les anciens APK de mise à jour qui ne servent plus (place libérée)
    Updater.cleanupOldApks(this)
  }
}
