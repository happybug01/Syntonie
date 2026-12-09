package com.syntonie

import android.content.Intent
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class LaunchTest {
  @Test
  fun mainActivityLaunches() {
    val a = Robolectric.buildActivity(MainActivity::class.java).create().start().resume().get()
    println("LAUNCH OK MainActivity finishing=${a.isFinishing}")
  }

  @Test
  fun settingsActivityLaunches() {
    val a = Robolectric.buildActivity(SettingsActivity::class.java).create().start().resume().get()
    println("LAUNCH OK SettingsActivity finishing=${a.isFinishing}")
  }

  @Test
  fun radioActivityLaunches() {
    val i = Intent().apply {
      putExtra("platform", "demo"); putExtra("label", "Démo"); putExtra("seeds", "[]")
      putExtra("name", "Radio Démo"); putExtra("animator", "Léa")
    }
    val a = Robolectric.buildActivity(RadioActivity::class.java, i).create().start().resume().get()
    println("LAUNCH OK RadioActivity finishing=${a.isFinishing}")
  }

  @Test
  fun shareActivityLaunches() {
    val i = Intent(Intent.ACTION_SEND).apply { type = "text/plain"; putExtra(Intent.EXTRA_TEXT, "test") }
    val a = Robolectric.buildActivity(ShareActivity::class.java, i).create().start().resume().get()
    println("LAUNCH OK ShareActivity finishing=${a.isFinishing}")
  }
}
