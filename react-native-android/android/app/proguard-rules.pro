# Add project specific ProGuard rules here.
# By default, the flags in this file are appended to flags specified
# in /usr/local/Cellar/android-sdk/24.3.3/tools/proguard/proguard-android.txt

# Keep app native modules and @ReactMethod signatures
-keep class com.nonsensechat.rn.** { *; }
-keepclassmembers class * {
    @com.facebook.react.bridge.ReactMethod <methods>;
    @com.facebook.react.uimanager.annotations.ReactProp <methods>;
    @com.facebook.react.uimanager.annotations.ReactPropGroup <methods>;
}

# Keep React Native & Hermes
-keep class com.facebook.react.** { *; }
-keep class com.facebook.hermes.** { *; }
-keep class com.facebook.fresco.** { *; }
-keep class com.facebook.drawee.** { *; }
-keep class com.facebook.imagepipeline.** { *; }
-dontwarn com.facebook.react.**
-dontwarn com.facebook.fresco.**

# Keep WebRTC
-keep class com.oney.WebRTCModule.** { *; }
-keep class org.webrtc.** { *; }
-dontwarn org.webrtc.**

# Keep Firebase Messaging & Core
-keep class com.google.firebase.** { *; }
-dontwarn com.google.firebase.**

# Keep RuStore SDK & VKPNS Push SDK
-keep class ru.rustore.sdk.** { *; }
-keep class com.vk.push.** { *; }
-dontwarn ru.rustore.sdk.**
-dontwarn com.vk.push.**
-dontwarn ru.ok.tracer.**
