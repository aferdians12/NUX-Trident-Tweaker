package com.tridenttweaker.editor

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.webkit.ConsoleMessage
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsControllerCompat

class MainActivity : TauriActivity() {
  private var bridge: TridentAndroidBridge? = null
  private var appWebView: WebView? = null
  private var pendingAudioPermissionRequest: PermissionRequest? = null
  private var pendingSpeechPermissionCallback: ((Boolean) -> Unit)? = null

  private val requestAudioPermissionLauncher =
    registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
      val req = pendingAudioPermissionRequest
      pendingAudioPermissionRequest = null
      if (req != null) {
        runOnUiThread {
          try {
            if (granted) {
              req.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
            } else {
              req.deny()
            }
          } catch (_: Exception) {
            // Ignore stale permission request
          }
        }
      }
      val cb = pendingSpeechPermissionCallback
      pendingSpeechPermissionCallback = null
      cb?.invoke(granted)
    }

  fun requestRecordAudioForSpeech(onResult: (Boolean) -> Unit) {
    val granted = ContextCompat.checkSelfPermission(
      this,
      Manifest.permission.RECORD_AUDIO
    ) == PackageManager.PERMISSION_GRANTED
    if (granted) {
      onResult(true)
      return
    }
    pendingSpeechPermissionCallback = onResult
    requestAudioPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
  }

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
    window.statusBarColor = Color.parseColor("#0B1020")
    @Suppress("DEPRECATION")
    window.navigationBarColor = Color.parseColor("#120A14")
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
    webView.setBackgroundColor(Color.parseColor("#090D1A"))
    // Clamp WebView textZoom so enlarged Android system fonts stay readable without breaking tight layouts
    val clampedTextZoom = (resources.configuration.fontScale * 100f).toInt().coerceIn(85, 115)
    webView.settings.textZoom = clampedTextZoom
    if (BuildConfig.DEBUG) {
      WebView.setWebContentsDebuggingEnabled(true)
    }
    val b = TridentAndroidBridge(this, webView)
    bridge = b
    webView.addJavascriptInterface(b, "__TRIDENT_ANDROID__")

    // Wrap WebChromeClient to safely grant WebView audio capture after runtime RECORD_AUDIO permission
    val delegateClient =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) webView.webChromeClient else null
    webView.webChromeClient = object : WebChromeClient() {
      override fun onPermissionRequest(request: PermissionRequest?) {
        if (request == null) return
        val wantsAudio = request.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)
        if (!wantsAudio) {
          if (delegateClient != null) {
            delegateClient.onPermissionRequest(request)
          } else {
            request.deny()
          }
          return
        }

        val originHost = request.origin?.host?.lowercase() ?: ""
        val isLocalOrigin =
          originHost == "localhost" ||
          originHost == "127.0.0.1" ||
          originHost == "tauri.localhost" ||
          request.origin?.scheme == "tauri" ||
          request.origin?.scheme == "asset"

        if (!isLocalOrigin) {
          request.deny()
          return
        }

        val granted = ContextCompat.checkSelfPermission(
          this@MainActivity,
          Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED

        if (granted) {
          try {
            request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
          } catch (_: Exception) {
            // Ignore stale permission request
          }
        } else {
          pendingAudioPermissionRequest?.deny()
          pendingAudioPermissionRequest = request
          requestAudioPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
        }
      }

      override fun onPermissionRequestCanceled(request: PermissionRequest?) {
        if (pendingAudioPermissionRequest == request) {
          pendingAudioPermissionRequest = null
        }
        delegateClient?.onPermissionRequestCanceled(request)
      }

      override fun onShowFileChooser(
        view: WebView?,
        filePathCallback: ValueCallback<Array<Uri>>?,
        fileChooserParams: FileChooserParams?
      ): Boolean {
        return delegateClient?.onShowFileChooser(view, filePathCallback, fileChooserParams)
          ?: super.onShowFileChooser(view, filePathCallback, fileChooserParams)
      }

      override fun onConsoleMessage(consoleMessage: ConsoleMessage?): Boolean {
        return delegateClient?.onConsoleMessage(consoleMessage)
          ?: super.onConsoleMessage(consoleMessage)
      }
    }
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
