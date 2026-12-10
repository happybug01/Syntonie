package com.syntonie

import com.syntonie.model.Track
import com.syntonie.radio.RadioEngine
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

// Régression : buildProfile ne doit jamais crasher, même avec 0, 1 ou 2 morceaux
// (k-means : assign[] a la taille des points, pas des centroïdes).
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class EngineTest {
  @Test
  fun buildProfileHandlesTinyPlaylists() {
    for (n in listOf(0, 1, 2, 3, 7, 50)) {
      val tracks = (1..n).map {
        Track(id = "t$it", platform = "spotify", title = "Titre $it", artist = "Artiste $it",
          genres = listOf("pop", "rock").take(1 + it % 2), popularity = 40 + it, year = 1990 + it)
      }
      val p = RadioEngine.buildProfile(tracks)
      assertEquals(n, p.count)
      if (n > 0) {
        // assignCluster doit rester dans les bornes
        val c = RadioEngine.assignCluster(tracks[0], p)
        assertEquals(true, c.isNotEmpty())
      }
    }
  }
}
