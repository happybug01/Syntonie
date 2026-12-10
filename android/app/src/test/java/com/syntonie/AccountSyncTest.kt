package com.syntonie

import com.syntonie.model.RadioRec
import com.syntonie.store.Store
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

// Le doc Firestore du site stocke rp.radios avec des seeds au format "track du site" :
// l'APK doit pouvoir les lire (Store.seedsFromJson) et les réécrire sans perte.
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class AccountSyncTest {
  @Test
  fun siteRadioJsonRoundTripsThroughStore() {
    val ctx = RuntimeEnvironment.getApplication()
    Store.init(ctx)

    // extrait façon site : seeds = objets track complets (champs du site)
    val siteRadio = JSONObject().apply {
      put("id", "r123")
      put("platform", "spotify")
      put("label", "Ma playlist")
      put("name", "Radio Funky")
      put("animator", "Max")
      put("createdAt", 1700000000000L)
      put("seeds", JSONArray().put(JSONObject().apply {
        put("id", "spotify:abc")
        put("platform", "spotify")
        put("title", "One More Time")
        put("artist", "Daft Punk")
        put("artistId", "4tZwfJ5c")
        put("album", "Discovery")
        put("albumArt", "https://i.scdn.co/image/abc")
        put("durationMs", 320000L)
        put("uri", "spotify:track:abc")
        put("previewUrl", "https://p.scdn.co/mp3-preview/abc")
        put("externalUrl", "https://open.spotify.com/track/abc")
        put("genres", JSONArray().put("french house"))
        put("popularity", 80)
        put("year", 2001)
        put("features", JSONObject.NULL)
      }))
    }

    // conversion pull() : seeds du cloud -> RadioRec APK
    val rec = RadioRec(
      id = siteRadio.getString("id"),
      platform = siteRadio.getString("platform"),
      label = siteRadio.getString("label"),
      name = siteRadio.getString("name"),
      animator = siteRadio.getString("animator"),
      seedsJson = siteRadio.getJSONArray("seeds").toString(),
      createdAt = siteRadio.getLong("createdAt"))

    Store.saveRadio(ctx, rec)
    val back = Store.getRadios(ctx).first { it.id == "r123" }
    assertEquals("Ma playlist", back.label)
    assertEquals("Radio Funky", back.name)

    val tracks = Store.seedsFromJson(back.seedsJson)
    assertEquals(1, tracks.size)
    assertEquals("spotify:abc", tracks[0].id)
    assertEquals("One More Time", tracks[0].title)
    assertEquals("Daft Punk", tracks[0].artist)
    assertEquals("french house", tracks[0].genres[0])
    assertEquals(320000L, tracks[0].durationMs)
    assertTrue(tracks[0].previewUrl.contains("scdn"))

    // push() : on resérialise -> le JSON reste relisible et contient les seeds
    val pushed = JSONArray(Store.getRadios(ctx).map { r ->
      JSONObject().put("id", r.id).put("platform", r.platform).put("label", r.label)
        .put("name", r.name).put("animator", r.animator)
        .put("seeds", JSONArray(Store.seedsFromJson(r.seedsJson).map { Store.trackToJson(it) }))
        .put("createdAt", r.createdAt)
    })
    val seeds = pushed.getJSONObject(0).getJSONArray("seeds").getJSONObject(0)
    assertEquals("One More Time", seeds.getString("title"))
    assertEquals(80, seeds.getInt("popularity"))
  }
}
