package com.nonsensechat.rn

import android.content.Intent
import android.net.Uri
import android.os.Build
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import ru.rustore.sdk.appupdate.listener.InstallStateUpdateListener
import ru.rustore.sdk.appupdate.manager.RuStoreAppUpdateManager
import ru.rustore.sdk.appupdate.manager.factory.RuStoreAppUpdateManagerFactory
import ru.rustore.sdk.appupdate.model.AppUpdateInfo
import ru.rustore.sdk.appupdate.model.AppUpdateOptions
import ru.rustore.sdk.appupdate.model.AppUpdateType
import ru.rustore.sdk.appupdate.model.InstallStatus
import ru.rustore.sdk.appupdate.model.UpdateAvailability
import ru.rustore.sdk.core.util.RuStoreUtils
import ru.rustore.sdk.pushclient.RuStorePushClient
import ru.rustore.sdk.review.RuStoreReviewManagerFactory

class RuStoreModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        @Volatile
        private var instance: RuStoreModule? = null

        fun emitPushToken(token: String) {
            val ctx = instance?.reactApplicationContext ?: return
            if (ctx.hasActiveReactInstance()) {
                try {
                    ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                        .emit("onRuStorePushToken", token)
                } catch (_: Throwable) {}
            }
        }
    }

    private var updateManager: RuStoreAppUpdateManager? = null
    private var lastAppUpdateInfo: AppUpdateInfo? = null
    private var installListener: InstallStateUpdateListener? = null

    init {
        instance = this
    }

    override fun getName(): String = "RuStoreModule"

    private fun getOrCreateUpdateManager(): RuStoreAppUpdateManager {
        val existing = updateManager
        if (existing != null) return existing
        val created = RuStoreAppUpdateManagerFactory.create(reactApplicationContext)
        updateManager = created
        return created
    }

    private fun getInstallerPackage(): String {
        return try {
            val pm = reactApplicationContext.packageManager
            val pkg = reactApplicationContext.packageName
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                pm.getInstallSourceInfo(pkg).installingPackageName ?: ""
            } else {
                @Suppress("DEPRECATION")
                pm.getInstallerPackageName(pkg) ?: ""
            }
        } catch (_: Throwable) {
            ""
        }
    }

    @ReactMethod
    fun getStoreInfo(promise: Promise) {
        try {
            val installed = try {
                RuStoreUtils.isRuStoreInstalled(reactApplicationContext)
            } catch (_: Throwable) {
                false
            }
            val pushInit = try {
                RuStorePushClient.isInitialized
            } catch (_: Throwable) {
                false
            }
            val map = Arguments.createMap().apply {
                putBoolean("isRuStoreBuild", BuildConfig.IS_RUSTORE_BUILD)
                putBoolean("isRuStoreInstalled", installed)
                putString("installerPackage", getInstallerPackage())
                putString("packageName", reactApplicationContext.packageName)
                putBoolean("pushInitialized", pushInit)
            }
            promise.resolve(map)
        } catch (e: Throwable) {
            promise.reject("RUSTORE_INFO_ERR", e.message, e)
        }
    }

    @ReactMethod
    fun checkRuStoreUpdate(promise: Promise) {
        try {
            val mgr = getOrCreateUpdateManager()
            mgr.getAppUpdateInfo()
                .addOnSuccessListener { info ->
                    lastAppUpdateInfo = info
                    val available = info.updateAvailability == UpdateAvailability.UPDATE_AVAILABLE
                    val map = Arguments.createMap().apply {
                        putBoolean("updateAvailable", available)
                        putString("version", info.availableVersionName ?: "")
                        putInt("versionCode", info.availableVersionCode.toInt())
                        putDouble("fileSize", info.fileSize.toDouble())
                        putString("releaseNotes", info.whatsNew ?: "")
                        putInt("priority", info.updatePriority)
                        putInt("installStatus", info.installStatus)
                    }
                    promise.resolve(map)
                }
                .addOnFailureListener { err ->
                    val map = Arguments.createMap().apply {
                        putBoolean("updateAvailable", false)
                        putString("reason", err.message ?: "unavailable")
                    }
                    promise.resolve(map)
                }
        } catch (e: Throwable) {
            val map = Arguments.createMap().apply {
                putBoolean("updateAvailable", false)
                putString("reason", e.message ?: "error")
            }
            promise.resolve(map)
        }
    }

    @ReactMethod
    fun startRuStoreUpdate(immediate: Boolean, promise: Promise) {
        try {
            val mgr = getOrCreateUpdateManager()
            val runFlow: (AppUpdateInfo) -> Unit = { info ->
                val type = if (immediate && info.isUpdateTypeAllowed(AppUpdateType.IMMEDIATE)) {
                    AppUpdateType.IMMEDIATE
                } else {
                    AppUpdateType.FLEXIBLE
                }

                installListener?.let { prev ->
                    try { mgr.unregisterListener(prev) } catch (_: Throwable) {}
                }
                val listener = InstallStateUpdateListener { state ->
                    val total = state.totalBytesToDownload.coerceAtLeast(1L)
                    val dl = state.bytesDownloaded.coerceAtLeast(0L)
                    val pct = ((dl * 100L) / total).toInt().coerceIn(0, 100)
                    try {
                        val ev = Arguments.createMap().apply {
                            putInt("progress", pct)
                            putDouble("downloadedBytes", dl.toDouble())
                            putDouble("totalBytes", total.toDouble())
                            putInt("installStatus", state.installStatus)
                        }
                        reactApplicationContext
                            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                            .emit("AppUpdateProgress", ev)
                    } catch (_: Throwable) {}

                    if (state.installStatus == InstallStatus.DOWNLOADED) {
                        try {
                            mgr.completeUpdate(
                                AppUpdateOptions.Builder().appUpdateType(AppUpdateType.FLEXIBLE).build()
                            )
                        } catch (_: Throwable) {}
                    }
                }
                installListener = listener
                mgr.registerListener(listener)

                val options = AppUpdateOptions.Builder().appUpdateType(type).build()
                mgr.startUpdateFlow(info, options)
                    .addOnSuccessListener { resultCode ->
                        promise.resolve(resultCode)
                    }
                    .addOnFailureListener { err ->
                        promise.reject("RUSTORE_UPDATE_ERR", err.message ?: "Не удалось запустить обновление", err)
                    }
            }

            val cached = lastAppUpdateInfo
            if (cached != null) {
                runFlow(cached)
            } else {
                mgr.getAppUpdateInfo()
                    .addOnSuccessListener { fresh ->
                        lastAppUpdateInfo = fresh
                        runFlow(fresh)
                    }
                    .addOnFailureListener { err ->
                        promise.reject("RUSTORE_UPDATE_INFO_ERR", err.message ?: "Обновление недоступно", err)
                    }
            }
        } catch (e: Throwable) {
            promise.reject("RUSTORE_UPDATE_EXC", e.message, e)
        }
    }

    @ReactMethod
    fun requestRuStoreReview(promise: Promise) {
        val installed = try {
            RuStoreUtils.isRuStoreInstalled(reactApplicationContext)
        } catch (_: Throwable) {
            false
        }
        if (!installed) {
            openCatalogFallback()
            val map = Arguments.createMap().apply {
                putBoolean("ok", true)
                putString("mode", "url")
            }
            promise.resolve(map)
            return
        }

        try {
            val reviewMgr = RuStoreReviewManagerFactory.create(reactApplicationContext)
            reviewMgr.requestReviewFlow()
                .addOnSuccessListener { reviewInfo ->
                    reviewMgr.launchReviewFlow(reviewInfo)
                        .addOnSuccessListener {
                            val map = Arguments.createMap().apply {
                                putBoolean("ok", true)
                                putString("mode", "in_app")
                            }
                            promise.resolve(map)
                        }
                        .addOnFailureListener {
                            openCatalogFallback()
                            val map = Arguments.createMap().apply {
                                putBoolean("ok", true)
                                putString("mode", "url_fallback")
                            }
                            promise.resolve(map)
                        }
                }
                .addOnFailureListener {
                    openCatalogFallback()
                    val map = Arguments.createMap().apply {
                        putBoolean("ok", true)
                        putString("mode", "url_fallback")
                    }
                    promise.resolve(map)
                }
        } catch (_: Throwable) {
            openCatalogFallback()
            val map = Arguments.createMap().apply {
                putBoolean("ok", true)
                putString("mode", "url_fallback")
            }
            promise.resolve(map)
        }
    }

    @ReactMethod
    fun openInRuStore(promise: Promise) {
        openCatalogFallback()
        promise.resolve(true)
    }

    private fun openCatalogFallback() {
        val pkg = reactApplicationContext.packageName
        try {
            val deepIntent = Intent(
                Intent.ACTION_VIEW,
                Uri.parse("rustore://apps.rustore.ru/app/$pkg")
            ).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            reactApplicationContext.startActivity(deepIntent)
            return
        } catch (_: Throwable) {}
        try {
            val webIntent = Intent(
                Intent.ACTION_VIEW,
                Uri.parse("https://www.rustore.ru/catalog/app/$pkg")
            ).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            reactApplicationContext.startActivity(webIntent)
        } catch (_: Throwable) {}
    }

    @ReactMethod
    fun getRuStorePushToken(promise: Promise) {
        try {
            if (RuStorePushClient.isInitialized) {
                RuStorePushClient.getToken()
                    .addOnSuccessListener { token ->
                        promise.resolve(token ?: RuStorePushService.getSavedToken(reactApplicationContext))
                    }
                    .addOnFailureListener {
                        promise.resolve(RuStorePushService.getSavedToken(reactApplicationContext))
                    }
            } else {
                promise.resolve(RuStorePushService.getSavedToken(reactApplicationContext))
            }
        } catch (_: Throwable) {
            promise.resolve(RuStorePushService.getSavedToken(reactApplicationContext))
        }
    }
}
