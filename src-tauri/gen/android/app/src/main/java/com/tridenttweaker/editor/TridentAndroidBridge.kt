package com.tridenttweaker.editor

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.media.midi.MidiDevice
import android.media.midi.MidiDeviceInfo
import android.media.midi.MidiInputPort
import android.media.midi.MidiManager
import android.media.midi.MidiOutputPort
import android.media.midi.MidiReceiver
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.provider.DocumentsContract
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.view.HapticFeedbackConstants
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.content.FileProvider
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.security.KeyStore
import java.util.concurrent.Executors
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class TridentAndroidBridge(
  private val activity: Activity,
  private val webView: WebView
) {
  private val mainHandler = Handler(Looper.getMainLooper())
  private val ioExecutor = Executors.newSingleThreadExecutor()
  private val midiManager = activity.getSystemService(Context.MIDI_SERVICE) as? MidiManager
  private val vibrator: Vibrator? by lazy {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val vm = activity.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
      vm?.defaultVibrator
    } else {
      @Suppress("DEPRECATION")
      activity.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
    }
  }

  private var openDevice: MidiDevice? = null
  private var openInputPort: MidiInputPort? = null
  private var openOutputPort: MidiOutputPort? = null
  private var isAppVisible = true

  private var pendingSafContent: String? = null
  private var speechRecognizer: SpeechRecognizer? = null
  private var speechReady = false
  private var speechStopRequested = false
  private var lastPartialText = ""
  private var lastRmsEmitAt = 0L

  companion object {
    const val REQ_SAF_CREATE_BACKUP = 4101
    const val REQ_SAF_CHOOSE_DIR = 4102
    private const val PREFS_NAME = "trident_secure_prefs"
    private const val KEY_BACKUP_TREE_URI = "auto_backup_tree_uri"
    private const val KEYSTORE_ALIAS_PREFIX = "trident_api_key_"
  }

  init {
    registerDeviceCallback()
  }

  private fun registerDeviceCallback() {
    val mm = midiManager ?: return
    val callback = object : MidiManager.DeviceCallback() {
      override fun onDeviceAdded(device: MidiDeviceInfo) {
        emitStateEvent("connected", device)
      }

      override fun onDeviceRemoved(device: MidiDeviceInfo) {
        if (openDevice?.info?.id == device.id) {
          closeInternal()
        }
        emitStateEvent("disconnected", device)
      }
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      mm.registerDeviceCallback(
        MidiManager.TRANSPORT_MIDI_BYTE_STREAM,
        { r -> mainHandler.post(r) },
        callback
      )
    } else {
      @Suppress("DEPRECATION")
      mm.registerDeviceCallback(callback, mainHandler)
    }
  }

  private fun emitStateEvent(state: String, info: MidiDeviceInfo) {
    val props = info.properties
    val name = props.getString(MidiDeviceInfo.PROPERTY_NAME)
      ?: props.getString(MidiDeviceInfo.PROPERTY_PRODUCT)
      ?: "MIDI Device ${info.id}"
    val payload = JSONObject().apply {
      put("portName", name)
      put("state", state)
      put("deviceId", info.id.toString())
    }.toString()
    val escaped = JSONObject.quote(payload)
    mainHandler.post {
      webView.evaluateJavascript(
        "window.__tridentOnAndroidMidiState && window.__tridentOnAndroidMidiState($escaped);",
        null
      )
    }
  }

  fun onAppVisibilityChanged(visible: Boolean) {
    isAppVisible = visible
    val escaped = JSONObject.quote(if (visible) "visible" else "hidden")
    mainHandler.post {
      webView.evaluateJavascript(
        "window.__tridentOnAndroidVisibility && window.__tridentOnAndroidVisibility($escaped);",
        null
      )
    }
  }

  private fun getAllMidiDevices(): Array<MidiDeviceInfo> {
    val mm = midiManager ?: return emptyArray()
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      mm.getDevicesForTransport(MidiManager.TRANSPORT_MIDI_BYTE_STREAM).toTypedArray()
    } else {
      @Suppress("DEPRECATION")
      mm.devices
    }
  }

  @JavascriptInterface
  fun isSupported(): Boolean = midiManager != null

  @JavascriptInterface
  fun exitApp() {
    activity.runOnUiThread {
      activity.finishAffinity()
    }
  }

  @JavascriptInterface
  fun getDeviceAbi(): String {
    return Build.SUPPORTED_ABIS.firstOrNull() ?: "universal"
  }

  @JavascriptInterface
  fun downloadAndInstallUpdate(apkUrl: String, fileName: String) {
    val allowedHosts = setOf(
      "github.com",
      "objects.githubusercontent.com",
      "release-assets.githubusercontent.com"
    )
    ioExecutor.execute {
      try {
        val safeName = fileName.replace(Regex("[^a-zA-Z0-9._-]"), "_")
        val outFile = File(activity.cacheDir, if (safeName.endsWith(".apk")) safeName else "$safeName.apk")
        var currentUrl = apkUrl
        var conn: HttpURLConnection? = null
        for (redirect in 0..5) {
          val parsed = URL(currentUrl)
          if (!parsed.protocol.equals("https", ignoreCase = true) || parsed.host.lowercase() !in allowedHosts) {
            throw Exception("Blocked untrusted update URL")
          }
          val c = parsed.openConnection() as HttpURLConnection
          c.instanceFollowRedirects = false
          c.connectTimeout = 15000
          c.readTimeout = 30000
          c.setRequestProperty("User-Agent", "NUX-Trident-Tweaker-Android")
          val code = c.responseCode
          if (code in 300..399) {
            val loc = c.getHeaderField("Location")
            c.disconnect()
            if (loc.isNullOrBlank()) throw Exception("Invalid redirect")
            currentUrl = loc
            continue
          }
          conn = c
          break
        }
        val activeConn = conn ?: throw Exception("Too many redirects")
        if (activeConn.responseCode !in 200..299) {
          val code = activeConn.responseCode
          activeConn.disconnect()
          throw Exception("HTTP $code")
        }
        val total = activeConn.contentLengthLong
        activeConn.inputStream.use { input ->
          FileOutputStream(outFile).use { output ->
            val buf = ByteArray(16384)
            var downloaded = 0L
            var lastEmit = 0L
            while (true) {
              val read = input.read(buf)
              if (read <= 0) break
              output.write(buf, 0, read)
              downloaded += read
              val now = System.currentTimeMillis()
              if (now - lastEmit > 250) {
                lastEmit = now
                val pct = if (total > 0) ((downloaded * 100) / total).toInt().coerceIn(0, 100) else -1
                emitUpdateStatus("downloading", pct, "")
              }
            }
          }
        }
        activeConn.disconnect()
        emitUpdateStatus("installing", 100, "")
        mainHandler.post {
          val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", outFile)
          val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
          }
          activity.startActivity(intent)
        }
      } catch (e: Exception) {
        emitUpdateStatus("error", 0, e.message ?: "Download failed")
      }
    }
  }

  private fun emitUpdateStatus(state: String, progress: Int, message: String) {
    val payload = JSONObject().apply {
      put("state", state)
      put("progress", progress)
      put("message", message)
    }.toString()
    mainHandler.post {
      webView.evaluateJavascript("window.__onAndroidUpdateProgress && window.__onAndroidUpdateProgress($payload);", null)
    }
  }

  @JavascriptInterface
  fun hapticTick() {
    performNativeHaptic(12)
  }

  @JavascriptInterface
  fun hapticPulse(durationMs: Int) {
    performNativeHaptic(durationMs)
  }

  private fun performNativeHaptic(durationMs: Int) {
    val ms = durationMs.coerceIn(8, 40).toLong()
    val vib = vibrator
    if (vib != null && vib.hasVibrator()) {
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          val effect = if (
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.R &&
            ms <= 14 &&
            vib.areAllEffectsSupported(VibrationEffect.EFFECT_TICK) == Vibrator.VIBRATION_EFFECT_SUPPORT_YES
          ) {
            VibrationEffect.createPredefined(VibrationEffect.EFFECT_TICK)
          } else {
            VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE)
          }

          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val attrs = VibrationAttributes.Builder()
              .setUsage(VibrationAttributes.USAGE_TOUCH)
              .build()
            vib.vibrate(effect, attrs)
          } else {
            vib.vibrate(effect)
          }
          return
        } else {
          @Suppress("DEPRECATION")
          vib.vibrate(ms)
          return
        }
      } catch (_: Exception) {
        // Fall back to View haptic feedback below
      }
    }

    mainHandler.post {
      webView.isHapticFeedbackEnabled = true
      val performed = webView.performHapticFeedback(
        HapticFeedbackConstants.KEYBOARD_TAP,
        HapticFeedbackConstants.FLAG_IGNORE_VIEW_SETTING
      )
      if (!performed) {
        webView.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
      }
    }
  }

  @JavascriptInterface
  fun listPorts(): String {
    val inputs = JSONArray()
    val outputs = JSONArray()
    for (info in getAllMidiDevices()) {
      val props = info.properties
      val name = props.getString(MidiDeviceInfo.PROPERTY_NAME)
        ?: props.getString(MidiDeviceInfo.PROPERTY_PRODUCT)
        ?: "MIDI Device ${info.id}"
      val manufacturer = props.getString(MidiDeviceInfo.PROPERTY_MANUFACTURER) ?: "Unknown"
      // Android MidiDeviceInfo: outputPortCount = ports app reads FROM; inputPortCount = ports app writes TO
      if (info.outputPortCount > 0) {
        inputs.put(JSONObject().apply {
          put("id", info.id.toString())
          put("name", name)
          put("manufacturer", manufacturer)
          put("direction", "input")
        })
      }
      if (info.inputPortCount > 0) {
        outputs.put(JSONObject().apply {
          put("id", info.id.toString())
          put("name", name)
          put("manufacturer", manufacturer)
          put("direction", "output")
        })
      }
    }
    return JSONObject().apply {
      put("inputs", inputs)
      put("outputs", outputs)
    }.toString()
  }

  @JavascriptInterface
  fun open(deviceIdStr: String, callbackId: String) {
    val mm = midiManager
    if (mm == null) {
      notifyOpResult(callbackId, false, "Android MidiManager is unavailable on this device.")
      return
    }
    val targetId = deviceIdStr.toIntOrNull()
    val targetInfo = getAllMidiDevices().firstOrNull { it.id == targetId }
    if (targetInfo == null) {
      notifyOpResult(callbackId, false, "MIDI device $deviceIdStr not found.")
      return
    }
    closeInternal()
    mm.openDevice(targetInfo, { device ->
      if (device == null) {
        notifyOpResult(callbackId, false, "Failed to open Android MIDI device $deviceIdStr.")
        return@openDevice
      }
      openDevice = device
      val outPort = if (targetInfo.outputPortCount > 0) device.openOutputPort(0) else null
      val inPort = if (targetInfo.inputPortCount > 0) device.openInputPort(0) else null
      if (outPort == null || inPort == null) {
        closeInternal()
        notifyOpResult(callbackId, false, "MIDI device ports are busy or unavailable.")
        return@openDevice
      }
      outPort.connect(object : MidiReceiver() {
        override fun onSend(msg: ByteArray, offset: Int, count: Int, timestamp: Long) {
          if (count <= 0) return
          val hex = StringBuilder(count * 2)
          for (i in 0 until count) {
            hex.append(String.format("%02X", msg[offset + i].toInt() and 0xFF))
          }
          val quoted = JSONObject.quote(hex.toString())
          mainHandler.post {
            webView.evaluateJavascript(
              "window.__tridentOnAndroidMidiRx && window.__tridentOnAndroidMidiRx($quoted);",
              null
            )
          }
        }
      })
      openOutputPort = outPort
      openInputPort = inPort
      notifyOpResult(callbackId, true, "")
    }, mainHandler)
  }

  @JavascriptInterface
  fun sendHex(hex: String): Boolean {
    if (!isAppVisible) return false
    val port = openInputPort ?: return false
    val len = hex.length / 2
    if (len <= 0) return false
    val bytes = ByteArray(len)
    for (i in 0 until len) {
      bytes[i] = hex.substring(i * 2, i * 2 + 2).toInt(16).toByte()
    }
    return try {
      port.send(bytes, 0, bytes.size)
      true
    } catch (_: Exception) {
      false
    }
  }

  @JavascriptInterface
  fun close() {
    closeInternal()
  }

  private fun closeInternal() {
    try { openOutputPort?.close() } catch (_: Exception) {}
    try { openInputPort?.close() } catch (_: Exception) {}
    try { openDevice?.close() } catch (_: Exception) {}
    openOutputPort = null
    openInputPort = null
    openDevice = null
  }

  private fun notifyOpResult(callbackId: String, ok: Boolean, error: String) {
    val cb = JSONObject.quote(callbackId)
    val err = JSONObject.quote(error)
    mainHandler.post {
      webView.evaluateJavascript(
        "window.__tridentOnAndroidOpResult && window.__tridentOnAndroidOpResult($cb, $ok, $err);",
        null
      )
    }
  }

  // ===== Storage Access Framework (SAF) Backups =====

  @JavascriptInterface
  fun exportBackupSaf(filename: String, jsonContent: String) {
    pendingSafContent = jsonContent
    val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
      addCategory(Intent.CATEGORY_OPENABLE)
      type = "application/json"
      putExtra(Intent.EXTRA_TITLE, filename)
    }
    activity.startActivityForResult(intent, REQ_SAF_CREATE_BACKUP)
  }

  @JavascriptInterface
  fun chooseAutoBackupFolder() {
    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
    }
    activity.startActivityForResult(intent, REQ_SAF_CHOOSE_DIR)
  }

  @JavascriptInterface
  fun getAutoBackupFolderUri(): String {
    val prefs = activity.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    return prefs.getString(KEY_BACKUP_TREE_URI, "") ?: ""
  }

  @JavascriptInterface
  fun writeAutoBackupFile(filename: String, jsonContent: String): Boolean {
    val prefs = activity.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    val uriStr = prefs.getString(KEY_BACKUP_TREE_URI, null) ?: return false
    return try {
      val treeUri = Uri.parse(uriStr)
      val docId = DocumentsContract.getTreeDocumentId(treeUri)
      val dirUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId)
      val created = DocumentsContract.createDocument(
        activity.contentResolver,
        dirUri,
        "application/json",
        filename
      ) ?: return false
      activity.contentResolver.openOutputStream(created)?.use { os ->
        OutputStreamWriter(os, Charsets.UTF_8).use { it.write(jsonContent) }
      }
      true
    } catch (_: Exception) {
      false
    }
  }

  fun handleActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
    if (resultCode != Activity.RESULT_OK || data?.data == null) return
    val uri = data.data!!
    if (requestCode == REQ_SAF_CREATE_BACKUP) {
      val content = pendingSafContent ?: return
      pendingSafContent = null
      ioExecutor.execute {
        try {
          activity.contentResolver.openOutputStream(uri)?.use { os ->
            OutputStreamWriter(os, Charsets.UTF_8).use { it.write(content) }
          }
        } catch (_: Exception) {}
      }
    } else if (requestCode == REQ_SAF_CHOOSE_DIR) {
      try {
        activity.contentResolver.takePersistableUriPermission(
          uri,
          Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
        )
        activity.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
          .edit()
          .putString(KEY_BACKUP_TREE_URI, uri.toString())
          .apply()
      } catch (_: Exception) {}
    }
  }

  // ===== AndroidKeyStore Secrets (API keys never exposed back to WebView) =====

  private fun getOrCreateAesKey(alias: String): SecretKey {
    val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    val existing = ks.getKey(alias, null) as? SecretKey
    if (existing != null) return existing
    val keyGen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    keyGen.init(
      KeyGenParameterSpec.Builder(
        alias,
        KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
      )
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        .build()
    )
    return keyGen.generateKey()
  }

  @JavascriptInterface
  fun saveSecretKey(vendor: String, apiKey: String): Boolean {
    return try {
      val alias = KEYSTORE_ALIAS_PREFIX + vendor
      val key = getOrCreateAesKey(alias)
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.ENCRYPT_MODE, key)
      val enc = cipher.doFinal(apiKey.trim().toByteArray(Charsets.UTF_8))
      val prefs = activity.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      prefs.edit()
        .putString("${alias}_iv", Base64.encodeToString(cipher.iv, Base64.NO_WRAP))
        .putString("${alias}_ct", Base64.encodeToString(enc, Base64.NO_WRAP))
        .apply()
      true
    } catch (_: Exception) {
      false
    }
  }

  @JavascriptInterface
  fun hasSecretKey(vendor: String): Boolean {
    val alias = KEYSTORE_ALIAS_PREFIX + vendor
    val prefs = activity.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    return prefs.contains("${alias}_ct")
  }

  private fun decryptSecretKey(vendor: String): String? {
    return try {
      val alias = KEYSTORE_ALIAS_PREFIX + vendor
      val prefs = activity.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      val ivB64 = prefs.getString("${alias}_iv", null) ?: return null
      val ctB64 = prefs.getString("${alias}_ct", null) ?: return null
      val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
      val key = ks.getKey(alias, null) as? SecretKey ?: return null
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, Base64.decode(ivB64, Base64.NO_WRAP)))
      String(cipher.doFinal(Base64.decode(ctB64, Base64.NO_WRAP)), Charsets.UTF_8)
    } catch (_: Exception) {
      null
    }
  }

  @JavascriptInterface
  fun callCloudLlm(vendor: String, model: String, prompt: String, callbackId: String) {
    ioExecutor.execute {
      val apiKey = decryptSecretKey(vendor)
      if (apiKey.isNullOrBlank()) {
        notifyOpResult(callbackId, false, "No API key stored in AndroidKeyStore for $vendor.")
        return@execute
      }
      try {
        val urlStr = when (vendor) {
          "gemini" -> "https://generativelanguage.googleapis.com/v1beta/models/$model:generateContent?key=$apiKey"
          "openai" -> "https://api.openai.com/v1/chat/completions"
          else -> throw IllegalArgumentException("Unsupported vendor: $vendor")
        }
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
          requestMethod = "POST"
          connectTimeout = 10000
          readTimeout = 20000
          doOutput = true
          setRequestProperty("Content-Type", "application/json")
          if (vendor == "openai") setRequestProperty("Authorization", "Bearer $apiKey")
        }
        val body = if (vendor == "gemini") {
          JSONObject().apply {
            put("contents", JSONArray().put(JSONObject().apply {
              put("parts", JSONArray().put(JSONObject().put("text", prompt)))
            }))
          }.toString()
        } else {
          JSONObject().apply {
            put("model", model)
            put("messages", JSONArray().put(JSONObject().put("role", "user").put("content", prompt)))
          }.toString()
        }
        conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
        val code = conn.responseCode
        val stream = if (code in 200..299) conn.inputStream else conn.errorStream
        val respText = stream.bufferedReader().readText()
        notifyOpResult(callbackId, code in 200..299, respText)
      } catch (e: Exception) {
        notifyOpResult(callbackId, false, e.message ?: "Cloud LLM request failed")
      }
    }
  }

  @JavascriptInterface
  fun setOrientationLock(mode: String) {
    val normalized = when (mode.lowercase()) {
      "landscape" -> "landscape"
      "auto" -> "auto"
      else -> "portrait"
    }
    activity.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      .edit()
      .putString("orientation_lock", normalized)
      .apply()
    mainHandler.post {
      activity.requestedOrientation = when (normalized) {
        "landscape" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        "auto" -> ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        else -> ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
      }
    }
  }

  @JavascriptInterface
  fun getOrientationLock(): String {
    return activity.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      .getString("orientation_lock", "portrait") ?: "portrait"
  }

  private fun emitSpeechEvent(
    type: String,
    text: String = "",
    error: String = "",
    level: Float? = null
  ) {
    val payload = JSONObject().apply {
      put("type", type)
      if (text.isNotEmpty()) put("text", text)
      if (error.isNotEmpty()) put("error", error)
      if (level != null) put("level", level.toDouble())
    }.toString()
    mainHandler.post {
      webView.evaluateJavascript(
        "window.__onAndroidSpeechEvent && window.__onAndroidSpeechEvent($payload)",
        null
      )
    }
  }

  @JavascriptInterface
  fun isVoiceInputAvailable(): Boolean {
    return try {
      SpeechRecognizer.isRecognitionAvailable(activity) ||
        Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
          .resolveActivity(activity.packageManager) != null
    } catch (_: Exception) {
      false
    }
  }

  @JavascriptInterface
  fun startVoiceInput(lang: String) {
    val host = activity as? MainActivity
    if (host == null) {
      emitSpeechEvent("error", error = "Voice input unavailable.")
      return
    }
    speechReady = false
    speechStopRequested = false
    lastPartialText = ""
    lastRmsEmitAt = 0L

    host.requestRecordAudioForSpeech { granted ->
      if (!granted) {
        emitSpeechEvent(
          "error",
          error = "Microphone permission denied. Allow mic access in device settings."
        )
        emitSpeechEvent("end")
        return@requestRecordAudioForSpeech
      }
      mainHandler.post {
        try {
          speechRecognizer?.cancel()
          speechRecognizer?.destroy()
          speechRecognizer = null

          if (!SpeechRecognizer.isRecognitionAvailable(activity)) {
            emitSpeechEvent(
              "error",
              error = "Speech recognition service not available on this device."
            )
            emitSpeechEvent("end")
            return@post
          }

          val sr = SpeechRecognizer.createSpeechRecognizer(activity)
          speechRecognizer = sr
          sr.setRecognitionListener(object : RecognitionListener {
            override fun onReadyForSpeech(params: Bundle?) {
              speechReady = true
              emitSpeechEvent("ready")
              if (speechStopRequested) {
                try {
                  sr.stopListening()
                } catch (_: Exception) {}
              }
            }

            override fun onBeginningOfSpeech() {}

            override fun onRmsChanged(rmsdB: Float) {
              val now = System.currentTimeMillis()
              if (now - lastRmsEmitAt < 55L) return
              lastRmsEmitAt = now
              val normalized = ((rmsdB + 2f) / 11f).coerceIn(0f, 1f)
              emitSpeechEvent("rms", level = normalized)
            }

            override fun onBufferReceived(buffer: ByteArray?) {}

            override fun onEndOfSpeech() {
              emitSpeechEvent("processing")
            }

            override fun onError(error: Int) {
              speechReady = false
              speechStopRequested = false
              // If user spoke words and final result timed out/missed, deliver the partial transcript!
              if (
                lastPartialText.isNotEmpty() &&
                (error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT)
              ) {
                emitSpeechEvent("final", text = lastPartialText)
                lastPartialText = ""
                emitSpeechEvent("end")
                return
              }
              val msg = when (error) {
                SpeechRecognizer.ERROR_AUDIO -> "Audio recording error."
                SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS ->
                  "Microphone permission denied."
                SpeechRecognizer.ERROR_NETWORK,
                SpeechRecognizer.ERROR_NETWORK_TIMEOUT ->
                  "Network error. Check internet or offline speech pack."
                SpeechRecognizer.ERROR_NO_MATCH -> "No speech detected. Hold mic and speak clearly."
                SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "Speech recognizer is busy. Try again."
                SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "No speech detected. Hold mic and speak clearly."
                SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED ->
                  "Selected language is not installed for speech recognition."
                else -> "Voice input failed (code $error)."
              }
              emitSpeechEvent("error", error = msg)
              emitSpeechEvent("end")
            }

            override fun onResults(results: Bundle?) {
              speechReady = false
              speechStopRequested = false
              val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
              val text = matches?.firstOrNull()?.trim().orEmpty().ifEmpty { lastPartialText }
              lastPartialText = ""
              if (text.isNotEmpty()) {
                emitSpeechEvent("final", text = text)
              } else {
                emitSpeechEvent("error", error = "No speech detected. Hold mic and speak clearly.")
              }
              emitSpeechEvent("end")
            }

            override fun onPartialResults(partialResults: Bundle?) {
              val matches = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
              val text = matches?.firstOrNull()?.trim() ?: ""
              if (text.isNotEmpty()) {
                lastPartialText = text
                emitSpeechEvent("partial", text = text)
              }
            }

            override fun onEvent(eventType: Int, params: Bundle?) {}
          })

          val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, if (lang.isNotBlank()) lang else "en-US")
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
          }
          sr.startListening(intent)
        } catch (e: Exception) {
          speechReady = false
          speechStopRequested = false
          emitSpeechEvent("error", error = e.message ?: "Failed to start voice recognition.")
          emitSpeechEvent("end")
        }
      }
    }
  }

  @JavascriptInterface
  fun stopVoiceInput() {
    mainHandler.post {
      try {
        speechStopRequested = true
        if (speechReady) {
          emitSpeechEvent("processing")
          // Only call stopListening() so SpeechRecognizer delivers final onResults() for Push-to-Talk
          speechRecognizer?.stopListening()
        }
      } catch (_: Exception) {
        // Ignore cleanup errors
      }
    }
  }

  @JavascriptInterface
  fun cancelVoiceInput() {
    mainHandler.post {
      try {
        speechReady = false
        speechStopRequested = false
        lastPartialText = ""
        speechRecognizer?.cancel()
        speechRecognizer?.destroy()
        speechRecognizer = null
      } catch (_: Exception) {
        // Ignore cleanup errors
      }
    }
  }
}
