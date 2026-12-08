package com.nonsensechat.rn

import android.content.Context
import ru.rustore.sdk.pushclient.messaging.exception.RuStorePushClientException
import ru.rustore.sdk.pushclient.messaging.model.RemoteMessage
import ru.rustore.sdk.pushclient.messaging.service.RuStoreMessagingService

class RuStorePushService : RuStoreMessagingService() {

    companion object {
        private const val PREFS_NAME = "NonsenseChatPrefs"
        private const val KEY_RUSTORE_TOKEN = "rustore_push_token"

        fun getSavedToken(context: Context): String? {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            return prefs.getString(KEY_RUSTORE_TOKEN, null)
        }
    }

    override fun onNewToken(token: String) {
        super.onNewToken(token)
        val prefs = applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit().putString(KEY_RUSTORE_TOKEN, token).apply()
        RuStoreModule.emitPushToken(token)
    }

    override fun onMessageReceived(message: RemoteMessage) {
        super.onMessageReceived(message)
        val data = message.data
        val notification = message.notification

        val title = notification?.title ?: data["title"] ?: "Беспонтовый Чат"
        val body = notification?.body ?: data["body"] ?: data["message"] ?: "Новое сообщение"
        val chatId = data["chatId"] ?: data["openChat"] ?: ""
        val msgId = data["msgId"] ?: data["messageId"] ?: data["lastMsgId"] ?: ""

        NotificationModule.showNotificationStatic(applicationContext, title, body, chatId, msgId)
    }

    override fun onError(errors: List<RuStorePushClientException>) {
        super.onError(errors)
    }
}
