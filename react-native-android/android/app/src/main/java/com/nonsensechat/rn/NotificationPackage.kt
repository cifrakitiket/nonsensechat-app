package com.nonsensechat.rn

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class NotificationPackage : ReactPackage {
    override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> {
        return listOf(
            NotificationModule(reactContext),
            SoundPlayerModule(reactContext),
            NativeStorageModule(reactContext),
            MediaPickerModule(reactContext),
            VoiceRecorderModule(reactContext),
            AppUpdaterModule(reactContext),
            NativeCoreModule(reactContext),
            VideoNoteRecorderModule(reactContext),
            RuStoreModule(reactContext)
        )
    }

    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> {
        return listOf(
            RoundVideoViewManager(),
            RoundCameraViewManager()
        )
    }
}
