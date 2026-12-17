package com.tridenttweaker.editor

import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
  private var bridge: TridentAndroidBridge? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    webView.setBackgroundColor(Color.parseColor("#111419"))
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
