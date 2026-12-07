package com.nonsensechat.rn

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableArray
import kotlin.concurrent.thread

class NativeCoreModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "NativeCoreModule"

    @ReactMethod(isBlockingSynchronousMethod = true)
    fun fastSearchMatchSync(haystack: String, needle: String): Boolean {
        return NativeCore.fastSearchMatch(haystack, needle)
    }

    @ReactMethod(isBlockingSynchronousMethod = true)
    fun waveformBarsSync(seed: String, count: Int): WritableArray {
        val arr = Arguments.createArray()
        val bars = NativeCore.waveformBars(seed, count)
        for (b in bars) {
            arr.pushInt(b)
        }
        return arr
    }

    @ReactMethod
    fun resolveDataUrl(dataUrl: String, ext: String, promise: Promise) {
        thread(start = true) {
            try {
                val path = NativeCore.resolveMediaSourceToFile(
                    reactApplicationContext.cacheDir,
                    dataUrl,
                    if (ext.isNotBlank()) ext else "mp4"
                )
                promise.resolve(path)
            } catch (e: Exception) {
                promise.reject("RESOLVE_ERR", e.message, e)
            }
        }
    }
}
