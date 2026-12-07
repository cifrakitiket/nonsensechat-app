package com.nonsensechat.rn

import android.graphics.Matrix
import android.graphics.Outline
import android.graphics.SurfaceTexture
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.Surface
import android.view.TextureView
import android.view.View
import android.view.ViewOutlineProvider
import android.widget.FrameLayout
import com.facebook.react.bridge.Arguments
import com.facebook.react.common.MapBuilder
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.annotations.ReactProp
import com.facebook.react.uimanager.events.RCTEventEmitter
import java.util.concurrent.Executors

class RoundVideoViewManager : SimpleViewManager<RoundVideoContainerView>() {
    override fun getName(): String = "NCRoundVideoView"

    override fun createViewInstance(reactContext: ThemedReactContext): RoundVideoContainerView {
        return RoundVideoContainerView(reactContext)
    }

    @ReactProp(name = "src")
    fun setSrc(view: RoundVideoContainerView, src: String?) {
        view.setVideoSource(src ?: "")
    }

    @ReactProp(name = "muted", defaultBoolean = true)
    fun setMuted(view: RoundVideoContainerView, muted: Boolean) {
        view.setVideoMuted(muted)
    }

    @ReactProp(name = "paused", defaultBoolean = false)
    fun setPaused(view: RoundVideoContainerView, paused: Boolean) {
        view.setVideoPaused(paused)
    }

    @ReactProp(name = "speed", defaultFloat = 1.0f)
    fun setSpeed(view: RoundVideoContainerView, speed: Float) {
        view.setVideoSpeed(speed)
    }

    override fun onDropViewInstance(view: RoundVideoContainerView) {
        super.onDropViewInstance(view)
        view.releasePlayer()
    }

    override fun getExportedCustomDirectEventTypeConstants(): Map<String, Any> {
        return MapBuilder.of(
            "onVideoProgress", MapBuilder.of("registrationName", "onVideoProgress"),
            "onVideoEnded", MapBuilder.of("registrationName", "onVideoEnded")
        )
    }
}

class RoundVideoContainerView(
    private val reactContext: ThemedReactContext
) : FrameLayout(reactContext), TextureView.SurfaceTextureListener {

    private val textureView = TextureView(reactContext)
    private val mainHandler = Handler(Looper.getMainLooper())
    private val ioExecutor = Executors.newSingleThreadExecutor()

    private var surface: Surface? = null
    private var mediaPlayer: MediaPlayer? = null
    private var currentSrc: String = ""
    private var resolvedPath: String? = null
    private var loadGeneration: Int = 0
    private var isPrepared: Boolean = false

    private var muted: Boolean = true
    private var paused: Boolean = false
    private var speed: Float = 1.0f

    private var videoWidth: Int = 0
    private var videoHeight: Int = 0

    private val progressRunnable = object : Runnable {
        override fun run() {
            val mp = mediaPlayer
            if (mp != null && isPrepared && !muted) {
                try {
                    if (mp.isPlaying) {
                        val pos = mp.currentPosition
                        val dur = mp.duration.coerceAtLeast(1)
                        val event = Arguments.createMap().apply {
                            putDouble("currentTime", pos / 1000.0)
                            putDouble("duration", dur / 1000.0)
                        }
                        reactContext
                            .getJSModule(RCTEventEmitter::class.java)
                            .receiveEvent(id, "onVideoProgress", event)
                    }
                } catch (_: Throwable) {}
            }
            if (mediaPlayer != null) {
                mainHandler.postDelayed(this, 150)
            }
        }
    }

    init {
        clipToOutline = true
        outlineProvider = object : ViewOutlineProvider() {
            override fun getOutline(view: View, outline: Outline) {
                outline.setOval(0, 0, view.width, view.height)
            }
        }
        textureView.isOpaque = false
        textureView.surfaceTextureListener = this
        addView(
            textureView,
            LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT, Gravity.CENTER)
        )
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        invalidateOutline()
        applyCenterCropMatrix()
    }

    override fun onSurfaceTextureAvailable(st: SurfaceTexture, width: Int, height: Int) {
        surface?.release()
        surface = Surface(st)
        applyCenterCropMatrix()
        prepareIfReady()
    }

    override fun onSurfaceTextureSizeChanged(st: SurfaceTexture, width: Int, height: Int) {
        applyCenterCropMatrix()
    }

    override fun onSurfaceTextureDestroyed(st: SurfaceTexture): Boolean {
        releasePlayer()
        surface?.release()
        surface = null
        return true
    }

    override fun onSurfaceTextureUpdated(st: SurfaceTexture) {}

    override fun onDetachedFromWindow() {
        super.onDetachedFromWindow()
        releasePlayer()
    }

    fun setVideoSource(src: String) {
        val clean = src.trim()
        if (clean == currentSrc) return
        currentSrc = clean
        resolvedPath = null
        loadGeneration += 1
        val gen = loadGeneration
        releasePlayer()

        if (clean.isEmpty()) return

        ioExecutor.execute {
            val resolved = NativeCore.resolveMediaSourceToFile(reactContext.cacheDir, clean, "mp4")
            mainHandler.post {
                if (gen != loadGeneration) return@post
                resolvedPath = resolved
                prepareIfReady()
            }
        }
    }

    fun setVideoMuted(nextMuted: Boolean) {
        val wasMuted = muted
        muted = nextMuted
        val mp = mediaPlayer ?: return
        if (!isPrepared) return
        try {
            if (muted) {
                mp.setVolume(0f, 0f)
                mp.isLooping = true
                if (!paused && !mp.isPlaying) {
                    mp.start()
                }
            } else {
                mp.setVolume(1f, 1f)
                mp.isLooping = false
                if (wasMuted) {
                    mp.seekTo(0)
                }
                applySpeed(mp)
                if (!paused) {
                    mp.start()
                }
            }
        } catch (_: Throwable) {}
    }

    fun setVideoPaused(nextPaused: Boolean) {
        paused = nextPaused
        val mp = mediaPlayer ?: return
        if (!isPrepared) return
        try {
            if (paused) {
                if (mp.isPlaying) mp.pause()
            } else {
                if (!mp.isPlaying) mp.start()
            }
        } catch (_: Throwable) {}
    }

    fun setVideoSpeed(nextSpeed: Float) {
        speed = nextSpeed.coerceIn(0.5f, 2.5f)
        val mp = mediaPlayer ?: return
        if (!isPrepared || muted) return
        applySpeed(mp)
    }

    private fun applySpeed(mp: MediaPlayer) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                mp.playbackParams = mp.playbackParams.setSpeed(speed)
            } catch (_: Throwable) {}
        }
    }

    private fun prepareIfReady() {
        val path = resolvedPath ?: return
        val surf = surface ?: return
        if (mediaPlayer != null) return

        val gen = loadGeneration
        val mp = MediaPlayer()
        mediaPlayer = mp
        isPrepared = false

        try {
            mp.setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MOVIE)
                    .build()
            )
            mp.setSurface(surf)
            mp.setDataSource(path)
            mp.setOnVideoSizeChangedListener { _, vw, vh ->
                videoWidth = vw
                videoHeight = vh
                applyCenterCropMatrix()
            }
            mp.setOnPreparedListener { player ->
                if (gen != loadGeneration) {
                    try { player.release() } catch (_: Throwable) {}
                    return@setOnPreparedListener
                }
                isPrepared = true
                videoWidth = player.videoWidth
                videoHeight = player.videoHeight
                applyCenterCropMatrix()
                if (muted) {
                    player.setVolume(0f, 0f)
                    player.isLooping = true
                } else {
                    player.setVolume(1f, 1f)
                    player.isLooping = false
                    applySpeed(player)
                }
                if (!paused) {
                    player.start()
                }
                mainHandler.removeCallbacks(progressRunnable)
                mainHandler.post(progressRunnable)
            }
            mp.setOnCompletionListener { player ->
                if (!muted) {
                    try {
                        reactContext
                            .getJSModule(RCTEventEmitter::class.java)
                            .receiveEvent(id, "onVideoEnded", Arguments.createMap())
                    } catch (_: Throwable) {}
                } else if (!paused) {
                    try {
                        player.seekTo(0)
                        player.start()
                    } catch (_: Throwable) {}
                }
            }
            mp.setOnErrorListener { _, _, _ ->
                isPrepared = false
                true
            }
            mp.prepareAsync()
        } catch (_: Throwable) {
            releasePlayer()
        }
    }

    private fun applyCenterCropMatrix() {
        val vw = textureView.width.toFloat()
        val vh = textureView.height.toFloat()
        if (vw <= 0f || vh <= 0f || videoWidth <= 0 || videoHeight <= 0) return

        val sx = vw / videoWidth.toFloat()
        val sy = vh / videoHeight.toFloat()
        val maxScale = maxOf(sx, sy)
        val xScale = (videoWidth.toFloat() * maxScale) / vw
        val yScale = (videoHeight.toFloat() * maxScale) / vh

        val matrix = Matrix()
        matrix.setScale(xScale, yScale, vw / 2f, vh / 2f)
        textureView.setTransform(matrix)
    }

    fun releasePlayer() {
        mainHandler.removeCallbacks(progressRunnable)
        isPrepared = false
        val mp = mediaPlayer
        mediaPlayer = null
        if (mp != null) {
            try {
                if (mp.isPlaying) mp.stop()
            } catch (_: Throwable) {}
            try {
                mp.release()
            } catch (_: Throwable) {}
        }
    }
}
