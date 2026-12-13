package com.nonsensechat.rn

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView

class InAppCheckoutActivity : Activity() {

    companion object {
        const val EXTRA_URL = "checkout_url"
        const val EXTRA_TITLE = "checkout_title"

        @Volatile
        var onResultCallback: ((String) -> Unit)? = null
    }

    private var webView: WebView? = null
    private var finishedWithResult = false

    private fun finishWithStatus(status: String) {
        if (finishedWithResult) return
        finishedWithResult = true
        val cb = onResultCallback
        onResultCallback = null
        cb?.invoke(status)
        finish()
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val url = intent?.getStringExtra(EXTRA_URL) ?: ""
        val titleText = intent?.getStringExtra(EXTRA_TITLE) ?: "Оплата в приложении"
        if (url.isBlank()) {
            finishWithStatus("cancelled")
            return
        }

        val density = resources.displayMetrics.density
        val dp = { v: Int -> (v * density).toInt() }

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.parseColor("#080C14"))
        }

        val header = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(Color.parseColor("#0F172A"))
            setPadding(dp(12), dp(36), dp(12), dp(12))
        }

        val closeBtn = TextView(this).apply {
            text = "✕ Закрыть"
            setTextColor(Color.parseColor("#7DD3FC"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            setPadding(dp(8), dp(6), dp(12), dp(6))
            setOnClickListener { finishWithStatus("cancelled") }
        }

        val titleView = TextView(this).apply {
            text = titleText
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15.5f)
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
            gravity = Gravity.CENTER
        }

        val spacer = View(this).apply {
            layoutParams = LinearLayout.LayoutParams(dp(64), dp(1))
        }

        header.addView(closeBtn)
        header.addView(titleView)
        header.addView(spacer)

        val progressBar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = 100
            progress = 15
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                dp(3)
            )
        }

        val wv = WebView(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                0,
                1f
            )
            setBackgroundColor(Color.parseColor("#080C14"))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.useWideViewPort = true
            settings.loadWithOverviewMode = true

            webChromeClient = object : WebChromeClient() {
                override fun onProgressChanged(view: WebView?, newProgress: Int) {
                    progressBar.progress = newProgress
                    progressBar.visibility = if (newProgress >= 100) View.GONE else View.VISIBLE
                }
            }

            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                    val target = request?.url?.toString() ?: return false
                    return handleUrl(target)
                }

                @Suppress("OVERRIDE_DEPRECATION")
                override fun shouldOverrideUrlLoading(view: WebView?, urlStr: String?): Boolean {
                    if (urlStr.isNullOrBlank()) return false
                    return handleUrl(urlStr)
                }
            }
        }
        webView = wv

        root.addView(header)
        root.addView(progressBar)
        root.addView(wv)
        setContentView(root)

        wv.loadUrl(url)
    }

    private fun handleUrl(targetUrl: String): Boolean {
        val lower = targetUrl.lowercase()
        if (
            lower.startsWith("nonsensechat://payment-done") ||
            lower.startsWith("nonsensechat-rustore://") ||
            lower.startsWith("https://nonsensechat.ru/") ||
            lower == "https://nonsensechat.ru"
        ) {
            finishWithStatus("completed")
            return true
        }
        if (!lower.startsWith("http://") && !lower.startsWith("https://")) {
            // Allow SBP / banking app deeplinks (sbp://, bank100000000...://, intent://)
            try {
                val intent = if (lower.startsWith("intent://")) {
                    Intent.parseUri(targetUrl, Intent.URI_INTENT_SCHEME)
                } else {
                    Intent(Intent.ACTION_VIEW, Uri.parse(targetUrl))
                }
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(intent)
                return true
            } catch (_: Throwable) {
                return true
            }
        }
        return false
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        val wv = webView
        if (wv != null && wv.canGoBack()) {
            wv.goBack()
        } else {
            finishWithStatus("cancelled")
        }
    }

    override fun onDestroy() {
        try {
            webView?.destroy()
        } catch (_: Throwable) {}
        webView = null
        if (!finishedWithResult) {
            finishWithStatus("cancelled")
        }
        super.onDestroy()
    }
}
