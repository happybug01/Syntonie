package com.syntonie

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import android.widget.Toast
import com.syntonie.update.Updater

class InstallReceiver : BroadcastReceiver() {
  override fun onReceive(ctx: Context, intent: Intent) {
    when (intent.action) {
      Updater.ACTION_INSTALL_RESULT -> {
        when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
          PackageInstaller.STATUS_PENDING_USER_ACTION -> {
            val confirm = if (Build.VERSION.SDK_INT >= 33) {
              intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
            } else {
              @Suppress("DEPRECATION") intent.getParcelableExtra(Intent.EXTRA_INTENT)
            }
            confirm?.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            if (confirm != null) try { ctx.startActivity(confirm) } catch (_: Exception) {}
          }
          PackageInstaller.STATUS_SUCCESS -> {
            Toast.makeText(ctx, "✅ Mise à jour installée et vérifiée !", Toast.LENGTH_LONG).show()
            Updater.cleanupOldApks(ctx)
          }
          else -> {
            val msg = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "erreur inconnue"
            Toast.makeText(ctx, "❌ Mise à jour refusée : $msg", Toast.LENGTH_LONG).show()
            Updater.cleanupOldApks(ctx)
          }
        }
      }
      // La nouvelle version tourne maintenant : on supprime l'ancien APK téléchargé
      Intent.ACTION_MY_PACKAGE_REPLACED -> Updater.cleanupOldApks(ctx)
    }
  }
}
