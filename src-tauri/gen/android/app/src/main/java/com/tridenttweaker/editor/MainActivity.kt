package com.tridenttweaker.editor

import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.graphics.Color
import android.os.Bundle
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsControllerCompat

class MainActivity : TauriActivity() {
  private var bridge: TridentAndroidBridge? = null
  private var appWebView: WebView? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    val prefs = getSharedPreferences("trident_secure_prefs", Context.MODE_PRIVATE)
    val savedOrientation = prefs.getString("orientation_lock", "portrait") ?: "portrait"
    requestedOrientation = when (savedOrientation) {
      "landscape" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
      "auto" -> ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
      else -> ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
    }
    super.onCreate(savedInstanceState)
    WindowCompat.setDecorFitsSystemWindows(window, true)
    @Suppress("DEPRECATION")
    window.statusBarColor = Color.parseColor("#20252E")
    @Suppress("DEPRECATION")
    window.navigationBarColor = Color.parseColor("#12161F")
    WindowInsetsControllerCompat(window, window.decorView).apply {
      isAppearanceLightStatusBars = false
      isAppearanceLightNavigationBars = false
    }
    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        val wv = appWebView
        if (wv != null) {
          wv.post {
            wv.evaluateJavascript("window.__handleAndroidBack && window.__handleAndroidBack()", null)
          }
        } else {
          isEnabled = false
          onBackPressedDispatcher.onBackPressed()
        }
      }
    })
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    appWebView = webView
    webView.isHapticFeedbackEnabled = true
    webView.setBackgroundColor(Color.parseColor("#111419"))
    // Clamp WebView textZoom so enlarged Android system fonts stay readable without breaking tight layouts
    val clampedTextZoom = (resources.configuration.fontScale * 100f).toInt().coerceIn(85, 115)
    webView.settings.textZoom = clampedTextZoom
    WebView.setWebContentsDebuggingEnabled(true)
    val b = TridentAndroidBridge(this, webView)
    bridge = b
    webView.addJavascriptInterface(b, "__TRIDENT_ANDROID__")
  }

  override fun onResume() {
    super.onResume()
    bridge?.onAppVisibilityChanged(true)
  }

  override fun onPause() {
    bridge?.onAppVisibilityChanged(false)
    super.onPause()
  }

  @Deprecated("Deprecated in Java")
  override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
    super.onActivityResult(requestCode, resultCode, data)
    bridge?.handleActivityResult(requestCode, resultCode, data)
  }
}
