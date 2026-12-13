package com.nonsensechat.rn

import android.content.Intent
import android.net.Uri
import android.os.Build
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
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
import ru.rustore.sdk.pay.RuStorePayClient
import ru.rustore.sdk.pay.model.AppUserEmail
import ru.rustore.sdk.pay.model.AppUserId
import ru.rustore.sdk.pay.model.DeveloperPayload
import ru.rustore.sdk.pay.model.OrderId
import ru.rustore.sdk.pay.model.PreferredPurchaseType
import ru.rustore.sdk.pay.model.ProductId
import ru.rustore.sdk.pay.model.ProductPurchase
import ru.rustore.sdk.pay.model.ProductPurchaseParams
import ru.rustore.sdk.pay.model.PurchaseAvailabilityResult
import ru.rustore.sdk.pay.model.Quantity
import ru.rustore.sdk.pay.model.SdkTheme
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

    @ReactMethod
    fun checkRuStorePayAvailability(promise: Promise) {
        val consoleConfigured =
            BuildConfig.RUSTORE_CONSOLE_APP_ID.isNotBlank() && BuildConfig.RUSTORE_CONSOLE_APP_ID != "0"
        if (!consoleConfigured) {
            val map = Arguments.createMap().apply {
                putBoolean("available", false)
                putBoolean("consoleAppIdConfigured", false)
                putString("reason", "console_app_id_not_set")
            }
            promise.resolve(map)
            return
        }
        try {
            RuStorePayClient.instance.getPurchaseInteractor().getPurchaseAvailability()
                .addOnSuccessListener { result ->
                    val ok = result is PurchaseAvailabilityResult.Available
                    val reason = if (result is PurchaseAvailabilityResult.Unavailable) {
                        result.cause.message ?: "unavailable"
                    } else {
                        ""
                    }
                    val map = Arguments.createMap().apply {
                        putBoolean("available", ok)
                        putBoolean("consoleAppIdConfigured", true)
                        putString("reason", reason)
                    }
                    promise.resolve(map)
                }
                .addOnFailureListener { err ->
                    val map = Arguments.createMap().apply {
                        putBoolean("available", false)
                        putBoolean("consoleAppIdConfigured", true)
                        putString("reason", err.message ?: "unavailable")
                    }
                    promise.resolve(map)
                }
        } catch (e: Throwable) {
            val map = Arguments.createMap().apply {
                putBoolean("available", false)
                putBoolean("consoleAppIdConfigured", consoleConfigured)
                putString("reason", e.message ?: "error")
            }
            promise.resolve(map)
        }
    }

    @ReactMethod
    fun getRuStoreProducts(productIds: ReadableArray, promise: Promise) {
        try {
            val ids = mutableListOf<ProductId>()
            for (i in 0 until productIds.size()) {
                val id = productIds.getString(i)
                if (!id.isNullOrBlank()) ids.add(ProductId(id))
            }
            if (ids.isEmpty()) {
                promise.resolve(Arguments.createArray())
                return
            }
            RuStorePayClient.instance.getProductInteractor().getProducts(ids)
                .addOnSuccessListener { list ->
                    val arr = Arguments.createArray()
                    for (p in list) {
                        val item = Arguments.createMap().apply {
                            putString("productId", p.productId.value)
                            putString("title", p.title.value)
                            putString("description", p.description?.value ?: "")
                            putString("amountLabel", p.amountLabel?.value ?: "")
                            putDouble("price", p.price?.value?.toDouble() ?: 0.0)
                            putString("currency", p.currency?.value ?: "RUB")
                        }
                        arr.pushMap(item)
                    }
                    promise.resolve(arr)
                }
                .addOnFailureListener {
                    promise.resolve(Arguments.createArray())
                }
        } catch (_: Throwable) {
            promise.resolve(Arguments.createArray())
        }
    }

    @ReactMethod
    fun purchaseRuStoreProduct(
        productId: String,
        userId: String,
        userEmail: String,
        promise: Promise
    ) {
        try {
            val params = ProductPurchaseParams(
                productId = ProductId(productId),
                quantity = Quantity(1),
                orderId = OrderId("nc_${System.currentTimeMillis()}"),
                developerPayload = if (userId.isNotBlank()) DeveloperPayload(userId) else null,
                appUserId = if (userId.isNotBlank()) AppUserId(userId) else null,
                appUserEmail = if (userEmail.isNotBlank()) AppUserEmail(userEmail) else null
            )
            RuStorePayClient.instance.getPurchaseInteractor()
                .purchase(params, PreferredPurchaseType.ONE_STEP, SdkTheme.DARK, null)
                .addOnSuccessListener { result ->
                    val map = Arguments.createMap().apply {
                        putBoolean("ok", true)
                        putString("purchaseId", result.purchaseId.value)
                        putString("orderId", result.orderId?.value ?: "")
                        putString("productId", result.productId.value)
                        putBoolean("sandbox", result.sandbox)
                    }
                    promise.resolve(map)
                }
                .addOnFailureListener { err ->
                    promise.reject("RUSTORE_PAY_ERR", err.message ?: "Покупка отменена или недоступна", err)
                }
        } catch (e: Throwable) {
            promise.reject("RUSTORE_PAY_EXC", e.message ?: "Ошибка RuStore Pay", e)
        }
    }

    @ReactMethod
    fun getRuStorePurchases(promise: Promise) {
        try {
            RuStorePayClient.instance.getPurchaseInteractor().getPurchases(null, null, null)
                .addOnSuccessListener { list ->
                    val arr = Arguments.createArray()
                    for (p in list) {
                        if (p is ProductPurchase) {
                            val item = Arguments.createMap().apply {
                                putString("purchaseId", p.purchaseId.value)
                                putString("productId", p.productId.value)
                                putString("status", p.status.toString())
                                putBoolean("sandbox", p.sandbox)
                            }
                            arr.pushMap(item)
                        }
                    }
                    promise.resolve(arr)
                }
                .addOnFailureListener {
                    promise.resolve(Arguments.createArray())
                }
        } catch (_: Throwable) {
            promise.resolve(Arguments.createArray())
        }
    }

    @ReactMethod
    fun openInAppCheckout(url: String, title: String, promise: Promise) {
        try {
            InAppCheckoutActivity.onResultCallback = { status ->
                val map = Arguments.createMap().apply {
                    putString("status", status)
                }
                promise.resolve(map)
            }
            val intent = Intent(reactApplicationContext, InAppCheckoutActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                putExtra(InAppCheckoutActivity.EXTRA_URL, url)
                putExtra(InAppCheckoutActivity.EXTRA_TITLE, title)
            }
            reactApplicationContext.startActivity(intent)
        } catch (e: Throwable) {
            InAppCheckoutActivity.onResultCallback = null
            promise.reject("CHECKOUT_ERR", e.message ?: "Не удалось открыть окно оплаты", e)
        }
    }
}
