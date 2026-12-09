package com.syntonie.update

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import com.syntonie.net.Net
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.io.FileInputStream
import java.security.MessageDigest

data class UpdateInfo(
  val versionCode: Int,
  val versionName: String,
  val size: Long,
  val url: String,
  val sha256: String,
  val minSdk: Int,
)

/**
 * Système de mise à jour intégré à l'APK :
 * vérifie la dernière version publiée (release GitHub « apk »), télécharge le nouvel APK
 * avec progression (%, Mo téléchargés / total / restants, Mo/s), vérifie le SHA-256,
 * installe via PackageInstaller (aucun permission spéciale requise, fonctionne dès Android 9 / API 28),
 * puis supprime l'ancien fichier téléchargé une fois la nouvelle version installée.
 */
object Updater {
  private const val RELEASE_API = "https://api.github.com/repos/happybug01/Syntonie/releases/tags/apk"
  const val ACTION_INSTALL_RESULT = "com.syntonie.INSTALL_RESULT"
  private val GH_HEADERS = mapOf(
    "Accept" to "application/vnd.github+json",
    "User-Agent" to "Syntonie-Android-App",
  )

  fun updatesDir(ctx: Context): File = File(ctx.cacheDir, "updates").apply { mkdirs() }

  fun currentVersionCode(ctx: Context): Int = try {
    val pi = ctx.packageManager.getPackageInfo(ctx.packageName, 0)
    if (Build.VERSION.SDK_INT >= 28) pi.longVersionCode.toInt() else @Suppress("DEPRECATION") pi.versionCode
  } catch (e: Exception) { 1 }

  fun currentVersionName(ctx: Context): String = try {
    ctx.packageManager.getPackageInfo(ctx.packageName, 0).versionName ?: "?"
  } catch (e: Exception) { "?" }

  /** Récupère les infos de la dernière version publiée (asset version.json de la release). */
  suspend fun fetchLatest(): UpdateInfo? = withContext(Dispatchers.IO) {
    try {
      val rel = Net.getJsonOrNull(RELEASE_API, GH_HEADERS) ?: return@withContext null
      val assets = rel.optJSONArray("assets") ?: return@withContext null
      var versionJsonUrl: String? = null
      var apkUrl: String? = null
      for (i in 0 until assets.length()) {
        val a = assets.getJSONObject(i)
        when (a.optString("name")) {
          "version.json" -> versionJsonUrl = a.optString("browser_download_url").takeIf { it.isNotBlank() }
          "Syntonie.apk" -> apkUrl = a.optString("browser_download_url").takeIf { it.isNotBlank() }
        }
      }
      val vj = versionJsonUrl ?: return@withContext null
      val j = Net.getJsonOrNull(vj, GH_HEADERS) ?: return@withContext null
      UpdateInfo(
        versionCode = j.getInt("versionCode"),
        versionName = j.optString("versionName", "?"),
        size = j.optLong("size", 0L),
        url = apkUrl ?: j.optString("url"),
        sha256 = j.optString("sha256", ""),
        minSdk = j.optInt("minSdk", 24),
      )
    } catch (e: Exception) { null }
  }

  /** Vraie si une version plus récente existe ET si l'appareil la supporte (min Android 9 / API 28 par défaut). */
  fun isNewer(ctx: Context, info: UpdateInfo): Boolean =
    info.versionCode > currentVersionCode(ctx) && Build.VERSION.SDK_INT >= info.minSdk.coerceAtLeast(28).let { if (it < 28) 28 else it }

  data class Progress(val downloaded: Long, val total: Long, val mbPerSec: Double) {
    val percent: Int get() = if (total > 0) (downloaded * 100 / total).toInt().coerceIn(0, 100) else 0
    val remaining: Long get() = (total - downloaded).coerceAtLeast(0L)
  }

  /**
   * Télécharge l'APK en flux avec progression (~5 callbacks/s) puis vérifie taille + SHA-256.
   * Retourne le fichier local prêt à installer. Lance une exception si incomplet/corrompu.
   */
  suspend fun download(ctx: Context, info: UpdateInfo, onProgress: (Progress) -> Unit): File = withContext(Dispatchers.IO) {
    val dest = File(updatesDir(ctx), "Syntonie-${info.versionCode}.apk")
    // reprise : fichier déjà complet et valide -> on ne retélécharge pas
    if (dest.exists() && (info.size <= 0 || dest.length() == info.size) &&
        (info.sha256.isBlank() || sha256Of(dest) == info.sha256.lowercase())) {
      onProgress(Progress(dest.length(), info.size.takeIf { it > 0 } ?: dest.length(), 0.0))
      return@withContext dest
    }
    if (dest.exists()) dest.delete()
    val req = okhttp3.Request.Builder().url(info.url).header("User-Agent", "Syntonie-Android-App").build()
    Net.http.newCall(req).execute().use { res ->
      if (!res.isSuccessful) throw Exception("Téléchargement : HTTP ${res.code}")
      val body = res.body ?: throw Exception("Réponse vide")
      val total = info.size.takeIf { it > 0 } ?: body.contentLength().coerceAtLeast(0L)
      body.byteStream().use { input ->
        dest.outputStream().use { out ->
          val buf = ByteArray(64 * 1024)
          var dl = 0L
          var winStart = System.nanoTime(); var winBytes = 0L; var lastCb = 0L
          while (true) {
            val n = input.read(buf)
            if (n < 0) break
            out.write(buf, 0, n)
            dl += n; winBytes += n
            val now = System.nanoTime()
            if (now - lastCb >= 200_000_000L) { // ~5 fois par seconde
              val dt = (now - winStart) / 1e9
              val mbps = if (dt > 0.001) winBytes / dt / 1_048_576.0 else 0.0
              onProgress(Progress(dl, total, mbps))
              winStart = now; winBytes = 0L; lastCb = now
            }
          }
          out.flush()
          onProgress(Progress(dl, total, 0.0))
        }
      }
    }
    if (info.size > 0 && dest.length() != info.size) {
      val got = dest.length(); dest.delete()
      throw Exception("Téléchargement incomplet ($got / ${info.size} octets)")
    }
    if (info.sha256.isNotBlank() && sha256Of(dest) != info.sha256.lowercase()) {
      dest.delete()
      throw Exception("Empreinte SHA-256 invalide : fichier corrompu, on recommence plus tard")
    }
    dest
  }

  fun sha256Of(f: File): String {
    val md = MessageDigest.getInstance("SHA-256")
    FileInputStream(f).use { input ->
      val buf = ByteArray(1 shl 20)
      while (true) { val n = input.read(buf); if (n < 0) break; md.update(buf, 0, n) }
    }
    return md.digest().joinToString("") { "%02x".format(it) }
  }

  /**
   * Installe l'APK via PackageInstaller (session) : le système vérifie puis affiche
   * sa propre fenêtre de confirmation — aucune permission « installer des apps » requise,
   * compatible Android 9 (API 28) et +.
   */
  fun install(ctx: Context, apk: File) {
    val pm = ctx.packageManager
    val installer = pm.packageInstaller
    // MODE_FULL_REPLACE = 1 (PackageInstaller.SessionParams.MODE_FULL_REPLACE, dispo dès API 21)
    val params = PackageInstaller.SessionParams(1)
    val sessionId = installer.createSession(params)
    val session = installer.openSession(sessionId)
    try {
      session.openWrite("syntonie-update", 0L, apk.length()).use { out ->
        apk.inputStream().use { it.copyTo(out) }
        session.fsync(out)
      }
      val intent = Intent(ACTION_INSTALL_RESULT).setPackage(ctx.packageName)
      val flags = PendingIntent.FLAG_UPDATE_CURRENT or
        if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
      session.commit(PendingIntent.getBroadcast(ctx, 0, intent, flags).intentSender)
    } finally {
      try { session.close() } catch (_: Exception) {}
    }
  }

  /**
   * Supprime les APK téléchargés des anciennes versions (celle en cours comprise) :
   * appelé au démarrage et quand la nouvelle version est installée (MY_PACKAGE_REPLACED),
   * pour ne jamais garder d'ancien fichier qui prend de la place.
   */
  fun cleanupOldApks(ctx: Context) {
    try {
      val cur = currentVersionCode(ctx)
      updatesDir(ctx).listFiles()?.forEach { f ->
        val vc = Regex("""Syntonie-(\d+)\.apk""").find(f.name)?.groupValues?.get(1)?.toIntOrNull() ?: Int.MAX_VALUE
        if (vc <= cur) f.delete()
      }
    } catch (_: Exception) {}
  }
}
