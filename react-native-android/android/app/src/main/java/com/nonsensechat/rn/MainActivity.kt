package com.nonsensechat.rn

import android.content.Intent
import android.os.Bundle
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate
import ru.rustore.sdk.pay.RuStorePayClient

class MainActivity : ReactActivity() {

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "nonsense-chat-react-native"

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate =
      DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled)

  override fun onCreate(savedInstanceState: Bundle?) {
      super.onCreate(savedInstanceState)
      if (savedInstanceState == null) {
          try {
              intent?.let { RuStorePayClient.instance.getIntentInteractor().proceedIntent(it) }
          } catch (_: Throwable) {}
      }
  }

  override fun onNewIntent(intent: Intent?) {
      super.onNewIntent(intent)
      setIntent(intent)
      try {
          intent?.let { RuStorePayClient.instance.getIntentInteractor().proceedIntent(it) }
      } catch (_: Throwable) {}
      val chatId = intent?.getStringExtra("chatId")
          ?: intent?.getStringExtra("openChat")
          ?: intent?.data?.lastPathSegment
      val msgId = intent?.getStringExtra("msgId")
          ?: intent?.data?.getQueryParameter("msgId")
          ?: ""
      if (!chatId.isNullOrEmpty()) {
          NotificationModule.emitOpenChatEvent(chatId, msgId)
      }
  }
}
