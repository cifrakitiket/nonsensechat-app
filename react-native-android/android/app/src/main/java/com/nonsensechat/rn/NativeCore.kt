package com.nonsensechat.rn

import android.util.Base64
import java.io.File
import java.io.FileOutputStream

object NativeCore {
    @Volatile
    private var libLoaded: Boolean = false

    init {
        try {
            System.loadLibrary("nc_core")
            libLoaded = true
        } catch (_: Throwable) {
            libLoaded = false
        }
    }

    external fun nativeDecodeDataUrlToFile(dataUrl: String, outPath: String): Boolean
    external fun nativeFastSearchMatch(haystack: String, needle: String): Boolean
    external fun nativeFuzzyScore(haystack: String, needle: String): Int
    external fun nativeSanitizePreview(raw: String, maxChars: Int): String
    external fun nativeWaveformBars(seed: String, count: Int): IntArray

    fun fastSearchMatch(haystack: String, needle: String): Boolean {
        if (needle.isEmpty()) return true
        if (haystack.isEmpty()) return false
        return if (libLoaded) {
            try {
                nativeFastSearchMatch(haystack, needle)
            } catch (_: Throwable) {
                haystack.lowercase().contains(needle.lowercase())
            }
        } else {
            haystack.lowercase().contains(needle.lowercase())
        }
    }

    fun fuzzyScore(haystack: String, needle: String): Int {
        if (needle.isBlank()) return 1
        if (haystack.isEmpty()) return 0
        if (libLoaded) {
            try {
                return nativeFuzzyScore(haystack, needle)
            } catch (_: Throwable) {}
        }
        val h = haystack.lowercase()
        val n = needle.trim().lowercase()
        if (h == n) return 1000
        if (h.startsWith(n)) return 850
        val idx = h.indexOf(n)
        return if (idx >= 0) (540 - idx.coerceAtMost(80)) else 0
    }

    fun sanitizePreview(raw: String, maxChars: Int = 140): String {
        if (raw.isEmpty()) return ""
        val cap = maxChars.coerceIn(16, 512)
        if (libLoaded) {
            try {
                return nativeSanitizePreview(raw, cap)
            } catch (_: Throwable) {}
        }
        val cleaned = raw
            .replace(Regex("<[^>]+>"), "")
            .replace(Regex("\\[ce:[^\\]]+\\]"), "✨")
            .replace(Regex("[*~|`]+"), "")
            .replace(Regex("\\s+"), " ")
            .trim()
        return if (cleaned.length > cap) cleaned.take(cap) + "…" else cleaned
    }

    fun waveformBars(seed: String, count: Int): IntArray {
        val safeCount = count.coerceIn(1, 64)
        if (libLoaded) {
            try {
                return nativeWaveformBars(seed, safeCount)
            } catch (_: Throwable) {}
        }
        var h = 2166136261L
        for (ch in seed) {
            h = (h xor ch.code.toLong()) * 16777619L
        }
        return IntArray(safeCount) { idx ->
            val v = kotlin.math.abs(((h shr ((idx % 16) * 2)) xor (idx.toLong() * 2654435761L)) % 76L).toInt()
            20 + v
        }
    }

    fun resolveMediaSourceToFile(cacheDir: File, source: String, defaultExt: String = "mp4"): String? {
        val trimmed = source.trim()
        if (trimmed.isEmpty()) return null
        if (
            trimmed.startsWith("http://") ||
            trimmed.startsWith("https://") ||
            trimmed.startsWith("file://") ||
            trimmed.startsWith("/")
        ) {
            return trimmed
        }
        if (!trimmed.startsWith("data:")) {
            return trimmed
        }

        val commaIdx = trimmed.indexOf(',')
        if (commaIdx <= 0 || commaIdx >= trimmed.length - 1) return null
        val header = trimmed.substring(0, commaIdx.coerceAtMost(96)).lowercase()
        val ext = when {
            header.contains("webm") -> "webm" // handles both data:video/webm and legacy data:audio/webm
            header.contains("video/mp4") -> "mp4"
            header.contains("audio/mp4") || header.contains("m4a") || header.contains("aac") -> "m4a"
            header.contains("ogg") || header.contains("opus") -> "ogg"
            header.contains("mp3") || header.contains("mpeg") -> "mp3"
            else -> defaultExt
        }

        val mediaDir = File(cacheDir, "nc_media")
        if (!mediaDir.exists()) {
            mediaDir.mkdirs()
        }

        val len = trimmed.length
        val midStart = (len / 2).coerceAtLeast(0)
        val midEnd = (midStart + 32).coerceAtMost(len)
        val sig = "${len}_${trimmed.substring(commaIdx + 1, (commaIdx + 49).coerceAtMost(len))}_${trimmed.substring(midStart, midEnd)}_${trimmed.substring((len - 32).coerceAtLeast(0))}"
        val hashHex = (sig.hashCode().toLong() and 0xFFFFFFFFL).toString(16) + "_" + len.toString(16)
        val outFile = File(mediaDir, "m_${hashHex}.$ext")

        if (outFile.exists() && outFile.length() > 0L) {
            outFile.setLastModified(System.currentTimeMillis())
            return outFile.absolutePath
        }

        val tmpFile = File(mediaDir, "tmp_${System.nanoTime()}.$ext")
        var ok = false
        if (libLoaded) {
            try {
                ok = nativeDecodeDataUrlToFile(trimmed, tmpFile.absolutePath)
            } catch (_: Throwable) {
                ok = false
            }
        }
        if (!ok) {
            try {
                val b64 = trimmed.substring(commaIdx + 1)
                val bytes = Base64.decode(b64, Base64.DEFAULT)
                if (bytes.isNotEmpty()) {
                    FileOutputStream(tmpFile).use { it.write(bytes) }
                    ok = true
                }
            } catch (_: Throwable) {
                ok = false
            }
        }

        if (!ok || !tmpFile.exists() || tmpFile.length() <= 0L) {
            try { tmpFile.delete() } catch (_: Throwable) {}
            return null
        }

        if (!tmpFile.renameTo(outFile)) {
            try {
                tmpFile.copyTo(outFile, overwrite = true)
                tmpFile.delete()
            } catch (_: Throwable) {
                return tmpFile.absolutePath
            }
        }

        pruneCacheDir(mediaDir, 80)
        return outFile.absolutePath
    }

    private fun pruneCacheDir(dir: File, maxFiles: Int) {
        try {
            val files = dir.listFiles() ?: return
            if (files.size <= maxFiles) return
            files.sortBy { it.lastModified() }
            val toDelete = files.size - maxFiles
            for (i in 0 until toDelete) {
                files[i].delete()
            }
        } catch (_: Throwable) {}
    }
}
