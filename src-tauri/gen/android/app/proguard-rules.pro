# Keep Tauri / Android WebView JNI & JavascriptInterface bridges
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.tridenttweaker.editor.** { *; }
-keep class app.tauri.** { *; }
-dontwarn app.tauri.**
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod
