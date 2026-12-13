package io.github.wopeh.fevlock

import android.content.pm.ApplicationInfo
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.WindowManager
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    // Edge to edge with light status and navigation bar icons on the dark app.
    enableEdgeToEdge(
      statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
      navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
    )
    super.onCreate(savedInstanceState)
    onBackPressedDispatcher.addCallback(this, back)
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
      keyboardShown(insets.isVisible(WindowInsetsCompat.Type.ime()))
      WindowInsetsCompat.CONSUMED
    }
  }

  private var webView: WebView? = null
  private var keyboardOpen = false
  private var layerOpen = false

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    this.webView = webView
  }

  /**
   * Back, as on any Android app (US-16 AC 3, AC 15, "Follow Android habits"):
   * - with the keyboard open, it only closes the keyboard;
   * - with a layer open in the page (a menu, the form, the details, a search, a group from
   *   the Groups tab), the page closes the top one: it gets the `fevlock-back` event;
   * - on the list, the app goes to the background. Not Android's default: that finishes the
   *   activity (always before Android 12, and here on 16 too), and Tauri then ends the
   *   process, and with it the open vault; AC 15 wants the 30 s background rule instead.
   * No browser history is involved: Chromium skips history entries a page adds without a
   * tap, so entries added again after a back made the next back leave the app.
   * The handler is always on, so it is registered before the keyboard's: from Android 13
   * the newest handler gets back first, and the keyboard's must win while it is open.
   */
  private val back = object : OnBackPressedCallback(true) {
    override fun handleOnBackPressed() {
      when {
        keyboardOpen ->
          WindowCompat.getInsetsController(window, window.decorView).hide(WindowInsetsCompat.Type.ime())
        layerOpen -> webView?.evaluateJavascript("window.dispatchEvent(new Event('fevlock-back'))", null)
        else -> moveTaskToBack(true)
      }
    }
  }

  /** From the page, through Rust and FevLockPlugin: whether a layer is open. */
  fun setLayerOpen(open: Boolean) {
    layerOpen = open
  }

  private fun keyboardShown(shown: Boolean) {
    // Before Android 13 the keyboard gets the back key first anyway.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) keyboardOpen = shown
  }
}
