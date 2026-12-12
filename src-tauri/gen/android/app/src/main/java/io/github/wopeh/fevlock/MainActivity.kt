package io.github.wopeh.fevlock

import android.content.pm.ApplicationInfo
import android.graphics.Color
import android.os.Bundle
import android.view.View
import android.view.WindowManager
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    // Edge to edge with light status and navigation bar icons on the dark app.
    enableEdgeToEdge(
      statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
      navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
    )
    super.onCreate(savedInstanceState)
    blockScreenCapture()
    keepContentClearOfSystemBars(findViewById(android.R.id.content))
  }

  /**
   * FLAG_SECURE (US-16 AC 9, US-03 AC 6): no screenshots or screen recording, and a
   * blank card in Recents. Debug builds leave it off, so issues can be screenshotted
   * while developing; release builds (the APKs for phones) always have it.
   */
  private fun blockScreenCapture() {
    val debuggable = applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0
    if (!debuggable) {
      window.setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE)
    }
  }

  /**
   * The window background (the app's colour) runs behind the system bars, but the web
   * content is padded clear of them, of display cutouts and of the keyboard
   * (US-16 AC 7). Padding the view also makes fields scroll above the keyboard.
   */
  private fun keepContentClearOfSystemBars(content: View) {
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val bars = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or
          WindowInsetsCompat.Type.displayCutout() or
          WindowInsetsCompat.Type.ime()
      )
      view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      WindowInsetsCompat.CONSUMED
    }
  }
}
