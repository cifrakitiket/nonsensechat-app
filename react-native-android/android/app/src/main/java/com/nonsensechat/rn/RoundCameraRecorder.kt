package com.nonsensechat.rn

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Matrix
import android.graphics.Outline
import android.graphics.RectF
import android.graphics.SurfaceTexture
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CaptureRequest
import android.media.MediaRecorder
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.util.Base64
import android.util.Size
import android.view.Gravity
import android.view.Surface
import android.view.TextureView
import android.view.View
import android.view.ViewOutlineProvider
import android.widget.FrameLayout
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.annotations.ReactProp
import java.io.ByteArrayOutputStream
import java.io.File
import java.lang.ref.WeakReference
import kotlin.concurrent.thread
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

private object RoundCameraController {
    @Volatile
    var activeViewRef: WeakReference<RoundCameraPreviewView>? = null
}

class RoundCameraViewManager : SimpleViewManager<RoundCameraPreviewView>() {
    override fun getName(): String = "NCRoundCameraView"

    override fun createViewInstance(reactContext: ThemedReactContext): RoundCameraPreviewView {
        val view = RoundCameraPreviewView(reactContext)
        RoundCameraController.activeViewRef = WeakReference(view)
        return view
    }

    @ReactProp(name = "facing")
    fun setFacing(view: RoundCameraPreviewView, facing: String?) {
        view.setFacingMode(if (facing == "back") "back" else "front")
    }

    @ReactProp(name = "active", defaultBoolean = true)
    fun setActive(view: RoundCameraPreviewView, active: Boolean) {
        view.setCameraActive(active)
    }

    override fun onDropViewInstance(view: RoundCameraPreviewView) {
        super.onDropViewInstance(view)
        if (RoundCameraController.activeViewRef?.get() === view) {
            RoundCameraController.activeViewRef = null
        }
        view.shutdown()
    }
}

class RoundCameraPreviewView(
    private val reactContext: ThemedReactContext
) : FrameLayout(reactContext), TextureView.SurfaceTextureListener {

    private val textureView = TextureView(reactContext)
    private val mainHandler = Handler(Looper.getMainLooper())
    private var bgThread: HandlerThread? = null
    private var bgHandler: Handler? = null

    private var cameraDevice: CameraDevice? = null
    private var captureSession: CameraCaptureSession? = null
    private var previewSize: Size = Size(640, 480)
    private var videoSize: Size = Size(480, 360)
    private var sensorOrientation: Int = 270
    private var isFrontFacing: Boolean = true

    private var facingMode: String = "front"
    private var cameraActive: Boolean = true

    private var mediaRecorder: MediaRecorder? = null
    private var outputFile: File? = null
    private var recordingStartedAtMs: Long = 0L
    @Volatile
    private var isRecording: Boolean = false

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
        configureTransform(w, h)
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        RoundCameraController.activeViewRef = WeakReference(this)
        startBgThread()
        if (cameraActive && textureView.isAvailable) {
            openCamera()
        }
    }

    override fun onDetachedFromWindow() {
        super.onDetachedFromWindow()
        shutdown()
    }

    override fun onSurfaceTextureAvailable(surface: SurfaceTexture, width: Int, height: Int) {
        configureTransform(width, height)
        if (cameraActive) {
            openCamera()
        }
    }

    override fun onSurfaceTextureSizeChanged(surface: SurfaceTexture, width: Int, height: Int) {
        configureTransform(width, height)
    }

    override fun onSurfaceTextureDestroyed(surface: SurfaceTexture): Boolean {
        closeCamera()
        return true
    }

    override fun onSurfaceTextureUpdated(surface: SurfaceTexture) {}

    fun setFacingMode(mode: String) {
        if (mode == facingMode || isRecording) return
        facingMode = mode
        if (cameraActive && textureView.isAvailable) {
            closeCamera()
            openCamera()
        }
    }

    fun setCameraActive(active: Boolean) {
        if (active == cameraActive) return
        cameraActive = active
        if (active) {
            startBgThread()
            if (textureView.isAvailable) openCamera()
        } else {
            shutdown()
        }
    }

    private fun startBgThread() {
        if (bgThread != null) return
        bgThread = HandlerThread("NCCameraBg").apply {
            start()
            bgHandler = Handler(looper)
        }
    }

    private fun stopBgThread() {
        try {
            bgThread?.quitSafely()
            bgThread?.join(400)
        } catch (_: Throwable) {}
        bgThread = null
        bgHandler = null
    }

    @SuppressLint("MissingPermission")
    private fun openCamera() {
        if (ContextCompat.checkSelfPermission(reactContext, Manifest.permission.CAMERA)
            != PackageManager.PERMISSION_GRANTED
        ) {
            return
        }
        startBgThread()
        val manager = reactContext.getSystemService(Context.CAMERA_SERVICE) as? CameraManager ?: return
        try {
            val wantedLens = if (facingMode == "back") {
                CameraCharacteristics.LENS_FACING_BACK
            } else {
                CameraCharacteristics.LENS_FACING_FRONT
            }
            var chosenId: String? = null
            for (cid in manager.cameraIdList) {
                val chars = manager.getCameraCharacteristics(cid)
                if (chars.get(CameraCharacteristics.LENS_FACING) == wantedLens) {
                    chosenId = cid
                    break
                }
            }
            if (chosenId == null && manager.cameraIdList.isNotEmpty()) {
                chosenId = manager.cameraIdList[0]
            }
            val camId = chosenId ?: return
            val chars = manager.getCameraCharacteristics(camId)
            sensorOrientation = chars.get(CameraCharacteristics.SENSOR_ORIENTATION) ?: 270
            isFrontFacing = chars.get(CameraCharacteristics.LENS_FACING) == CameraCharacteristics.LENS_FACING_FRONT

            val map = chars.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP)
            if (map != null) {
                val previewSizes = map.getOutputSizes(SurfaceTexture::class.java)
                if (!previewSizes.isNullOrEmpty()) {
                    previewSize = pickBestSize(previewSizes, 640, 480)
                }
                val recSizes = map.getOutputSizes(MediaRecorder::class.java)
                if (!recSizes.isNullOrEmpty()) {
                    videoSize = pickBestSize(recSizes, 480, 360)
                }
            }

            mainHandler.post { configureTransform(textureView.width, textureView.height) }

            manager.openCamera(camId, object : CameraDevice.StateCallback() {
                override fun onOpened(device: CameraDevice) {
                    cameraDevice = device
                    startPreviewSession()
                }

                override fun onDisconnected(device: CameraDevice) {
                    device.close()
                    if (cameraDevice === device) cameraDevice = null
                }

                override fun onError(device: CameraDevice, error: Int) {
                    device.close()
                    if (cameraDevice === device) cameraDevice = null
                }
            }, bgHandler)
        } catch (_: Throwable) {}
    }

    private fun pickBestSize(sizes: Array<Size>, targetW: Int, targetH: Int): Size {
        val reasonable = sizes.filter { it.width <= 720 && it.height <= 720 }
        val pool = if (reasonable.isNotEmpty()) reasonable else sizes.toList()
        return pool.minByOrNull { s ->
            abs(s.width - targetW) + abs(s.height - targetH)
        } ?: sizes[0]
    }

    private fun configureTransform(viewWidth: Int, viewHeight: Int) {
        if (viewWidth <= 0 || viewHeight <= 0) return
        val matrix = Matrix()
        val viewRect = RectF(0f, 0f, viewWidth.toFloat(), viewHeight.toFloat())
        // Camera2 preview buffers are landscape (width > height); rotated in portrait display
        val bufW = previewSize.height.toFloat()
        val bufH = previewSize.width.toFloat()
        val scale = max(viewWidth / bufW, viewHeight / bufH)
        val scaledW = bufW * scale
        val scaledH = bufH * scale
        matrix.setScale(scaledW / viewWidth, scaledH / viewHeight, viewRect.centerX(), viewRect.centerY())
        textureView.setTransform(matrix)
    }

    private fun startPreviewSession() {
        val device = cameraDevice ?: return
        val st = textureView.surfaceTexture ?: return
        try {
            captureSession?.close()
            captureSession = null
            st.setDefaultBufferSize(previewSize.width, previewSize.height)
            val previewSurface = Surface(st)
            val builder = device.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW)
            builder.addTarget(previewSurface)
            builder.set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_VIDEO)
            device.createCaptureSession(
                listOf(previewSurface),
                object : CameraCaptureSession.StateCallback() {
                    override fun onConfigured(session: CameraCaptureSession) {
                        if (cameraDevice == null) return
                        captureSession = session
                        try {
                            session.setRepeatingRequest(builder.build(), null, bgHandler)
                        } catch (_: Throwable) {}
                    }

                    override fun onConfigureFailed(session: CameraCaptureSession) {}
                },
                bgHandler
            )
        } catch (_: Throwable) {}
    }

    fun startRecordingInternal(onDone: (Result<Boolean>) -> Unit) {
        if (isRecording) {
            onDone(Result.success(true))
            return
        }
        val device = cameraDevice
        val st = textureView.surfaceTexture
        if (device == null || st == null) {
            onDone(Result.failure(IllegalStateException("Камера ещё не готова")))
            return
        }

        mainHandler.post {
            try {
                captureSession?.close()
                captureSession = null

                val file = File(reactContext.cacheDir, "vnote_rec_${System.currentTimeMillis()}.mp4")
                outputFile = file

                val mr = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    MediaRecorder(reactContext)
                } else {
                    @Suppress("DEPRECATION")
                    MediaRecorder()
                }
                mr.setAudioSource(MediaRecorder.AudioSource.MIC)
                mr.setVideoSource(MediaRecorder.VideoSource.SURFACE)
                mr.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
                mr.setOutputFile(file.absolutePath)
                mr.setVideoEncodingBitRate(460_000)
                mr.setVideoFrameRate(24)
                mr.setVideoSize(videoSize.width, videoSize.height)
                mr.setVideoEncoder(MediaRecorder.VideoEncoder.H264)
                mr.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
                mr.setAudioEncodingBitRate(64_000)
                mr.setAudioSamplingRate(44100)
                mr.setAudioChannels(1)
                mr.setOrientationHint(sensorOrientation)
                mr.prepare()
                mediaRecorder = mr

                st.setDefaultBufferSize(previewSize.width, previewSize.height)
                val previewSurface = Surface(st)
                val recorderSurface = mr.surface

                val builder = device.createCaptureRequest(CameraDevice.TEMPLATE_RECORD)
                builder.addTarget(previewSurface)
                builder.addTarget(recorderSurface)
                builder.set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_VIDEO)

                device.createCaptureSession(
                    listOf(previewSurface, recorderSurface),
                    object : CameraCaptureSession.StateCallback() {
                        override fun onConfigured(session: CameraCaptureSession) {
                            captureSession = session
                            try {
                                session.setRepeatingRequest(builder.build(), null, bgHandler)
                                mr.start()
                                recordingStartedAtMs = System.currentTimeMillis()
                                isRecording = true
                                onDone(Result.success(true))
                            } catch (e: Throwable) {
                                cleanupRecorder(deleteFile = true)
                                onDone(Result.failure(e))
                            }
                        }

                        override fun onConfigureFailed(session: CameraCaptureSession) {
                            cleanupRecorder(deleteFile = true)
                            onDone(Result.failure(IllegalStateException("Не удалось запустить запись камеры")))
                        }
                    },
                    bgHandler
                )
            } catch (e: Throwable) {
                cleanupRecorder(deleteFile = true)
                onDone(Result.failure(e))
            }
        }
    }

    fun stopRecordingInternal(onDone: (Result<Map<String, Any>>) -> Unit) {
        if (!isRecording) {
            onDone(Result.failure(IllegalStateException("Запись не активна")))
            return
        }
        // Capture circular frame thumbnail BEFORE stopping MediaRecorder
        mainHandler.post {
            val coverDataUrl = captureCoverDataUrl()
            val file = outputFile
            val durationSec = max(1, ((System.currentTimeMillis() - recordingStartedAtMs) / 1000.0).roundToInt())

            isRecording = false
            try {
                captureSession?.stopRepeating()
            } catch (_: Throwable) {}

            try {
                mediaRecorder?.stop()
            } catch (_: Throwable) {}
            try {
                mediaRecorder?.reset()
                mediaRecorder?.release()
            } catch (_: Throwable) {}
            mediaRecorder = null

            // Restore preview-only session while modal closes
            startPreviewSession()

            thread(start = true) {
                try {
                    if (file == null || !file.exists() || file.length() <= 0L) {
                        onDone(Result.failure(IllegalStateException("Файл видеокружка пуст")))
                        return@thread
                    }
                    val bytes = file.readBytes()
                    val videoB64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
                    val videoDataUrl = "data:video/mp4;base64,$videoB64"
                    try { file.delete() } catch (_: Throwable) {}
                    outputFile = null

                    onDone(
                        Result.success(
                            mapOf(
                                "videoDataUrl" to videoDataUrl,
                                "coverDataUrl" to coverDataUrl,
                                "duration" to durationSec,
                                "fileSize" to bytes.size
                            )
                        )
                    )
                } catch (e: Throwable) {
                    onDone(Result.failure(e))
                }
            }
        }
    }

    fun cancelRecordingInternal() {
        isRecording = false
        cleanupRecorder(deleteFile = true)
        mainHandler.post { startPreviewSession() }
    }

    private fun captureCoverDataUrl(): String {
        return try {
            val rawBmp = textureView.bitmap ?: return ""
            val size = min(rawBmp.width, rawBmp.height)
            val x = (rawBmp.width - size) / 2
            val y = (rawBmp.height - size) / 2
            val square = Bitmap.createBitmap(rawBmp, x, y, size, size)
            val scaled = Bitmap.createScaledBitmap(square, 240, 240, true)
            val bos = ByteArrayOutputStream()
            scaled.compress(Bitmap.CompressFormat.JPEG, 72, bos)
            if (square !== rawBmp) square.recycle()
            if (scaled !== square) scaled.recycle()
            rawBmp.recycle()
            "data:image/jpeg;base64," + Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP)
        } catch (_: Throwable) {
            ""
        }
    }

    private fun cleanupRecorder(deleteFile: Boolean) {
        try { mediaRecorder?.reset() } catch (_: Throwable) {}
        try { mediaRecorder?.release() } catch (_: Throwable) {}
        mediaRecorder = null
        if (deleteFile) {
            try { outputFile?.delete() } catch (_: Throwable) {}
            outputFile = null
        }
    }

    private fun closeCamera() {
        isRecording = false
        cleanupRecorder(deleteFile = true)
        try { captureSession?.close() } catch (_: Throwable) {}
        captureSession = null
        try { cameraDevice?.close() } catch (_: Throwable) {}
        cameraDevice = null
    }

    fun shutdown() {
        closeCamera()
        stopBgThread()
    }
}

class VideoNoteRecorderModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "VideoNoteRecorderModule"

    @ReactMethod
    fun startRecording(promise: Promise) {
        val cam = ContextCompat.checkSelfPermission(reactApplicationContext, Manifest.permission.CAMERA)
        val mic = ContextCompat.checkSelfPermission(reactApplicationContext, Manifest.permission.RECORD_AUDIO)
        if (cam != PackageManager.PERMISSION_GRANTED || mic != PackageManager.PERMISSION_GRANTED) {
            promise.reject("PERM_DENIED", "Нет разрешений на камеру и микрофон")
            return
        }
        val view = RoundCameraController.activeViewRef?.get()
        if (view == null) {
            promise.reject("NO_CAMERA_VIEW", "Камера не инициализирована")
            return
        }
        view.startRecordingInternal { res ->
            res.onSuccess { promise.resolve(it) }
            res.onFailure { promise.reject("REC_START_ERR", it.message, it) }
        }
    }

    @ReactMethod
    fun stopRecording(promise: Promise) {
        val view = RoundCameraController.activeViewRef?.get()
        if (view == null) {
            promise.reject("NO_CAMERA_VIEW", "Камера не инициализирована")
            return
        }
        view.stopRecordingInternal { res ->
            res.onSuccess { data ->
                val map = Arguments.createMap().apply {
                    putString("videoDataUrl", data["videoDataUrl"] as? String ?: "")
                    putString("coverDataUrl", data["coverDataUrl"] as? String ?: "")
                    putInt("duration", (data["duration"] as? Int) ?: 1)
                    putInt("fileSize", (data["fileSize"] as? Int) ?: 0)
                }
                promise.resolve(map)
            }
            res.onFailure { promise.reject("REC_STOP_ERR", it.message, it) }
        }
    }

    @ReactMethod
    fun cancelRecording(promise: Promise) {
        try {
            RoundCameraController.activeViewRef?.get()?.cancelRecordingInternal()
            promise.resolve(true)
        } catch (e: Throwable) {
            promise.resolve(false)
        }
    }
}
