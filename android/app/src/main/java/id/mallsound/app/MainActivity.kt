package id.mallsound.app

import android.Manifest
import android.app.AlertDialog
import android.app.DownloadManager
import android.os.Environment
import android.webkit.JavascriptInterface
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.os.PowerManager
import android.provider.Settings
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.inputmethod.InputMethodManager
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import org.json.JSONTokener

/**
 * Shell native MallSound: memuat https://mallz12.my.id di WebView yang
 * dirancang supaya pemutaran TIDAK berhenti / stuck di latar belakang,
 * tanpa ekstensi Always Active Window dan tanpa Lemur Browser.
 *
 * Empat lapisnya (semuanya perlu, satu saja tidak cukup):
 *
 * 1. [BackgroundWebView] — Chromium tidak pernah diberi tahu halaman
 *    disembunyikan, jadi media + timer tidak ditangguhkan native.
 * 2. Script "always active" yang disuntik di document-start ke frame
 *    utama DAN iframe YouTube (addDocumentStartJavaScript berjalan di
 *    setiap frame yang origin-nya cocok, sebelum script halaman) —
 *    document.hidden selalu false, visibilityState selalu "visible",
 *    persis yang dilakukan ekstensi Always Active Window di semua
 *    frame. Ini yang membuat aturan "tunda lagu berikutnya saat
 *    hidden" di web tidak pernah terpicu, jadi ganti lagu otomatis
 *    benar-benar jalan dan tidak diam saja.
 * 3. [MediaPlaybackService] — foreground service mediaPlayback +
 *    wake lock + MediaSession/notifikasi, supaya proses & CPU tetap
 *    hidup saat layar mati dan bisa dikontrol dari notifikasi.
 * 4. Tombol Back memindahkan aplikasi ke latar belakang
 *    (moveTaskToBack), bukan menghancurkan WebView. Menutup total
 *    lewat tombol "Tutup" di notifikasi.
 */
class MainActivity : AppCompatActivity() {

    private lateinit var webView: BackgroundWebView
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var popupWebView: BackgroundWebView? = null
    private var customView: View? = null
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null
    private var batteryDialogShown = false

    /**
     * Polling status lagu dari sisi native. Ini jalur utama pembaruan
     * notifikasi (judul/artis/cover/putar-jeda), bukan sekadar cadangan:
     * jembatan MallSoundBridge (addWebMessageListener) tidak tersedia di
     * semua WebView HP, dan di perangkat seperti itu notifikasi macet di
     * tampilan awal "MallSound / Sedang berjalan" walau lagu sudah bunyi.
     * evaluateJavascript selalu tersedia, jadi polling ini yang
     * memastikan notifikasi ikut berganti setiap lagu berganti.
     */
    private val stateHandler = Handler(Looper.getMainLooper())
    // Android WebView tidak punya Media Session API sama sekali, jadi
    // status putar/jeda disimpulkan dari posisi lagu yang disimpan web
    // (mallsound_saved_time): bergerak = bunyi, diam >4 detik = jeda.
    private var lastSavedTime = -1
    private var lastSavedTimeChangeAt = 0L
    private var inferredPlaying = false
    @Volatile private var appInForeground = true
    @Volatile private var lastKnownPlaying = false
    private val statePollRunnable = object : Runnable {
        override fun run() {
            pollPlaybackState()
            // Adaptif hemat baterai: depan 1,5 dtk; latar belakang
            // sambil bunyi 4 dtk (judul notifikasi tetap menyusul
            // cepat, jembatan web biasanya lebih dulu); jeda di
            // latar belakang 15 dtk.
            val delay = when {
                appInForeground -> STATE_POLL_MS
                lastKnownPlaying -> 4000L
                else -> 15000L
            }
            stateHandler.postDelayed(this, delay)
        }
    }

    private fun notifyAppVisibility(visible: Boolean) {
        if (!::webView.isInitialized) return
        try {
            webView.evaluateJavascript(
                "window.__mallsoundAppVisible=$visible;" +
                    "window.dispatchEvent(new CustomEvent('mallsound-app-visibility'," +
                    "{detail:{visible:$visible}}));",
                null
            )
        } catch (_: Exception) {
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        requestNotificationPermission()

        webView = BackgroundWebView(this)
        configureWebView(webView)
        webView.addJavascriptInterface(AndroidBridge(this), "AndroidBridge")
        installAlwaysActiveScript(webView)
        installStateBridge(webView)
        setContentView(webView)
        // Keyboard: WebView harus bisa menerima fokus sentuh. Tanpa ini,
        // menekan kolom search hanya memfokuskan input di halaman tapi
        // keyboard Android tidak pernah muncul.
        webView.isFocusable = true
        webView.isFocusableInTouchMode = true
        webView.requestFocus(View.FOCUS_DOWN)
        window.setSoftInputMode(
            WindowManager.LayoutParams.SOFT_INPUT_STATE_UNSPECIFIED or
                WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
        )

        MediaPlaybackService.controlCallback = { action -> onNativeControl(action) }
        MediaPlaybackService.start(this)
        webView.loadUrl(MALLSOUND_URL)
        stateHandler.postDelayed(statePollRunnable, STATE_POLL_MS)
    }

    override fun onResume() {
        super.onResume()
        appInForeground = true
        notifyAppVisibility(true)
        if (::webView.isInitialized && !webView.hasFocus()) {
            webView.requestFocus(View.FOCUS_DOWN)
        }
        // Kalau service sempat dibunuh sistem, hidupkan lagi saat dibuka.
        MediaPlaybackService.start(this)
        maybeAskBatteryOptimization()
    }

    override fun onPause() {
        // SENGAJA tidak memanggil webView.onPause() / pauseTimers():
        // itu yang membekukan pemutar + watchdog pergantian lagu.
        super.onPause()
    }

    override fun onStop() {
        // Layar mati / pindah aplikasi: web mematikan animasi +
        // canvas dan melonggarkan poller, musik tetap bunyi.
        appInForeground = false
        notifyAppVisibility(false)
        super.onStop()
    }

    override fun onDestroy() {
        if (isFinishing && ::webView.isInitialized) {
            stateHandler.removeCallbacks(statePollRunnable)
            MediaPlaybackService.controlCallback = null
            (webView.parent as? ViewGroup)?.removeView(webView)
            webView.destroy()
        }
        super.onDestroy()
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        when {
            customView != null -> hideCustomView()
            ::webView.isInitialized && webView.canGoBack() -> webView.goBack()
            // Back di halaman utama = ke latar belakang, musik tetap bunyi.
            else -> moveTaskToBack(true)
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == REQUEST_FILE_CHOOSER) {
            val result = WebChromeClient.FileChooserParams.parseResult(resultCode, data)
            filePathCallback?.onReceiveValue(result)
            filePathCallback = null
        }
    }

    // ── Kontrol dari notifikasi / lock screen / headset ─────────────

    private fun onNativeControl(action: String) {
        runOnUiThread {
            if (!::webView.isInitialized) return@runOnUiThread
            if (action == "stop") {
                webView.evaluateJavascript(
                    "window.__mallsoundNativeControl && window.__mallsoundNativeControl('pause');",
                    null
                )
                finishAndRemoveTask()
                return@runOnUiThread
            }
            val safe = when (action) {
                "play", "pause", "next", "prev" -> action
                else -> return@runOnUiThread
            }
            webView.evaluateJavascript(
                "window.__mallsoundNativeControl && window.__mallsoundNativeControl('$safe');",
                null
            )
        }
    }

    /** Jembatan Hybrid Offline Download untuk web di dalam APK. */
    inner class AndroidBridge(private val context: Context) {
        @JavascriptInterface
        fun downloadAudio(url: String, fileName: String) {
            val safeFileName = fileName
                .replace(Regex("[\\/:*?\"<>|]"), "")
                .trim()
                .ifBlank { "MallSound" }
            val request = DownloadManager.Request(Uri.parse(url))
                .setTitle(safeFileName)
                .setDescription("Mengunduh lagu MallSound")
                .setNotificationVisibility(
                    DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED
                )
                .setDestinationInExternalPublicDir(
                    Environment.DIRECTORY_MUSIC,
                    "/MallSound/" + safeFileName + ".mp3"
                )
                .setAllowedOverMetered(true)
                .setAllowedOverRoaming(true)
            val manager =
                context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
            manager.enqueue(request)
        }
    }

    // ── Konfigurasi WebView ──────────────────────────────────────────

    private fun configureWebView(view: BackgroundWebView) {
        view.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            // Lagu berikutnya harus bisa mulai sendiri di latar belakang
            // tanpa sentuhan pengguna.
            mediaPlaybackRequiresUserGesture = false
            javaScriptCanOpenWindowsAutomatically = true
            setSupportMultipleWindows(true)
            loadsImagesAutomatically = true
            loadWithOverviewMode = true
            useWideViewPort = true
            builtInZoomControls = false
            displayZoomControls = false
            allowContentAccess = true
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            // Penanda untuk kode web: di APK ini halaman selalu aktif,
            // jadi jangan tunda pergantian lagu walau document.hidden.
            userAgentString = userAgentString + " MallSoundAndroid/1.1"
        }
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(view, true)

        view.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest
            ): Boolean {
                if (!request.isForMainFrame) return false
                val url = request.url
                val host = url.host?.lowercase() ?: return false
                if (isAllowedHost(host)) return false
                // Link luar (Spotify, dsb.) dibuka di browser/aplikasi luar.
                return try {
                    startActivity(Intent(Intent.ACTION_VIEW, url))
                    true
                } catch (_: Exception) {
                    true
                }
            }

            override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                super.onPageStarted(view, url, favicon)
                // Fallback untuk WebView lama tanpa document-start script:
                // suntik manual (hanya frame utama yang bisa dijangkau).
                if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
                    view.evaluateJavascript(ALWAYS_ACTIVE_SCRIPT, null)
                }
            }

            override fun onPageFinished(view: WebView, url: String?) {
                super.onPageFinished(view, url)
                // Pastikan fungsi kontrol notifikasi terpasang di dunia
                // JavaScript halaman utama. Script-nya idempoten: kalau
                // versi document-start sudah jalan di dunia yang sama,
                // pemanggilan ini tidak melakukan apa-apa.
                view.evaluateJavascript(ALWAYS_ACTIVE_SCRIPT, null)
                pollPlaybackState()
            }
        }

        view.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView,
                callback: ValueCallback<Array<Uri>>,
                params: FileChooserParams
            ): Boolean {
                filePathCallback?.onReceiveValue(null)
                filePathCallback = callback
                return try {
                    @Suppress("DEPRECATION")
                    startActivityForResult(params.createIntent(), REQUEST_FILE_CHOOSER)
                    true
                } catch (_: Exception) {
                    filePathCallback = null
                    false
                }
            }

            override fun onCreateWindow(
                view: WebView,
                isDialog: Boolean,
                isUserGesture: Boolean,
                resultMsg: Message
            ): Boolean {
                // Pop-up login (Firebase/Google) dibuka sebagai dialog
                // WebView supaya alurnya tidak putus. Catatan: Google
                // bisa menolak login di WebView; login email tetap jalan.
                val popup = BackgroundWebView(this@MainActivity)
                configureWebView(popup)
                installAlwaysActiveScript(popup)
                installStateBridge(popup)
                popupWebView = popup
                val dialog = AlertDialog.Builder(this@MainActivity)
                    .setView(popup)
                    .setOnDismissListener {
                        if (popupWebView === popup) popupWebView = null
                        (popup.parent as? ViewGroup)?.removeView(popup)
                        popup.destroy()
                    }
                    .create()
                // Keyboard di pop-up login: dialog harus mengizinkan
                // resize dan WebView pop-up harus menerima fokus native,
                // kalau tidak kolom sandi Google tidak bisa diketik.
                dialog.window?.setSoftInputMode(
                    WindowManager.LayoutParams.SOFT_INPUT_STATE_UNSPECIFIED or
                        WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
                )
                dialog.setOnShowListener {
                    popup.isFocusable = true
                    popup.isFocusableInTouchMode = true
                    popup.requestFocus(View.FOCUS_DOWN)
                }
                popup.webChromeClient = object : WebChromeClient() {
                    override fun onCloseWindow(window: WebView) {
                        dialog.dismiss()
                    }
                }
                dialog.show()
                val transport = resultMsg.obj as WebView.WebViewTransport
                transport.webView = popup
                resultMsg.sendToTarget()
                return true
            }

            override fun onShowCustomView(view: View, callback: CustomViewCallback) {
                if (customView != null) {
                    callback.onCustomViewHidden()
                    return
                }
                customView = view
                customViewCallback = callback
                val container = FrameLayout(this@MainActivity).apply {
                    setBackgroundColor(android.graphics.Color.BLACK)
                    addView(
                        view,
                        FrameLayout.LayoutParams(
                            ViewGroup.LayoutParams.MATCH_PARENT,
                            ViewGroup.LayoutParams.MATCH_PARENT
                        )
                    )
                }
                setContentView(container)
            }

            override fun onHideCustomView() = hideCustomView()

            override fun onPermissionRequest(request: PermissionRequest) {
                // Mikrofon/kamera tidak dibutuhkan untuk memutar musik.
                request.deny()
            }
        }

        view.isFocusable = true
        view.isFocusableInTouchMode = true
        view.setOnTouchListener { v, event ->
            if (event.action == MotionEvent.ACTION_DOWN && !v.hasFocus()) {
                v.requestFocusFromTouch()
            }
            false
        }

        view.setDownloadListener { url, _, _, _, _ ->
            try {
                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
            } catch (_: Exception) {
                // abaikan
            }
        }
    }

    private fun hideCustomView() {
        if (customView == null) return
        customView = null
        customViewCallback?.onCustomViewHidden()
        customViewCallback = null
        (webView.parent as? ViewGroup)?.removeView(webView)
        setContentView(webView)
    }

    private fun isAllowedHost(host: String): Boolean {
        return host == "mallz12.my.id" ||
            host.endsWith(".mallz12.my.id") ||
            host == "www.youtube.com" ||
            host == "m.youtube.com" ||
            host == "music.youtube.com" ||
            host == "www.youtube-nocookie.com" ||
            host == "accounts.google.com" ||
            host.endsWith(".firebaseapp.com") ||
            host.endsWith(".google.com")
    }

    // ── Polling status lagu untuk notifikasi ─────────────────────────

    private fun pollPlaybackState() {
        if (!::webView.isInitialized || isFinishing) return
        try {
            webView.evaluateJavascript(STATE_PROBE_SCRIPT) { result ->
                if (result.isNullOrBlank() || result == "null") return@evaluateJavascript
                try {
                    val inner = JSONTokener(result).nextValue() as? String
                        ?: return@evaluateJavascript
                    if (inner.isBlank()) return@evaluateJavascript
                    val json = JSONObject(inner)
                    val href = json.optString("href", "")
                    if (!href.contains("mallz12.my.id")) return@evaluateJavascript
                    val title = json.optString("title", "")
                    // Metadata belum terisi (halaman baru dimuat): jangan
                    // timpa notifikasi dengan judul kosong.
                    if (title.isBlank()) return@evaluateJavascript
                    val playing = if (json.optBoolean("playingKnown", false)) {
                        json.optBoolean("playing", false)
                    } else {
                        val savedTime = json.optInt("savedTime", -1)
                        val now = System.currentTimeMillis()
                        if (savedTime != lastSavedTime) {
                            if (lastSavedTime != -1) inferredPlaying = true
                            lastSavedTime = savedTime
                            lastSavedTimeChangeAt = now
                        } else if (now - lastSavedTimeChangeAt > 4000) {
                            inferredPlaying = false
                        }
                        inferredPlaying
                    }
                    lastKnownPlaying = playing
                    MediaPlaybackService.updateState(
                        applicationContext,
                        title,
                        json.optString("artist", ""),
                        playing,
                        json.optString("artwork", "")
                    )
                } catch (_: Exception) {
                    // Hasil probe rusak: polling berikutnya menyusul.
                }
            }
        } catch (_: Exception) {
            // WebView sedang dihancurkan: abaikan.
        }
    }

    // ── Script always-active + jembatan status ───────────────────────

    /** Munculkan keyboard saat kolom input web disentuh/difokuskan. */
    private fun showKeyboard() {
        runOnUiThread {
            val target = popupWebView
                ?: if (::webView.isInitialized) webView else return@runOnUiThread
            target.requestFocus(View.FOCUS_DOWN)
            val imm = getSystemService(Context.INPUT_METHOD_SERVICE)
                as? InputMethodManager
            // Jeda kecil supaya fokus native selesai dulu sebelum IME
            // diminta tampil; tanpa ini sebagian HP mengabaikan perintahnya.
            target.postDelayed({
                imm?.showSoftInput(target, InputMethodManager.SHOW_IMPLICIT)
            }, 60)
        }
    }

    private fun installAlwaysActiveScript(view: BackgroundWebView) {
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(
                view,
                ALWAYS_ACTIVE_SCRIPT,
                setOf(
                    "https://mallz12.my.id",
                    "https://www.youtube.com",
                    "https://www.youtube-nocookie.com",
                    "https://m.youtube.com",
                    "https://music.youtube.com",
                    "https://accounts.google.com"
                )
            )
        }
    }

    private fun installStateBridge(view: BackgroundWebView) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return
        // Origin MallSound boleh melapor status + fokus; halaman login
        // Google hanya boleh melapor fokus (untuk keyboard), status
        // lagu dari origin lain diabaikan di bawah. Iframe YouTube
        // tidak punya akses ke jembatan ini.
        WebViewCompat.addWebMessageListener(
            view,
            "MallSoundBridge",
            setOf("https://mallz12.my.id", "https://accounts.google.com")
        ) { _, message, sourceOrigin, isMainFrame, _ ->
            if (!isMainFrame) return@addWebMessageListener
            val data = message.data ?: return@addWebMessageListener
            try {
                val json = JSONObject(data)
                if (json.optString("type") == "focus") {
                    showKeyboard()
                    return@addWebMessageListener
                }
                if (sourceOrigin.host != "mallz12.my.id") {
                    return@addWebMessageListener
                }
                lastKnownPlaying = json.optBoolean("playing", false)
                MediaPlaybackService.updateState(
                    applicationContext,
                    json.optString("title", "MallSound"),
                    json.optString("artist", ""),
                    json.optBoolean("playing", false),
                    json.optString("artwork", "")
                )
            } catch (_: Exception) {
                // Laporan status rusak: abaikan, laporan berikutnya menyusul.
            }
        }
    }

    // ── Izin ─────────────────────────────────────────────────────────

    private fun requestNotificationPermission() {
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
            != PackageManager.PERMISSION_GRANTED
        ) {
            ActivityCompat.requestPermissions(
                this,
                arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                REQUEST_NOTIFICATIONS
            )
        }
    }

    /**
     * HP Xiaomi/Oppo/Vivo/Samsung agresif membunuh aplikasi latar
     * belakang. Tanpa pengecualian baterai, lagu bisa berhenti setelah
     * beberapa menit walau semua lapis di atas sudah benar — jadi
     * tawarkan sekali di awal, dengan penjelasan.
     */
    private fun maybeAskBatteryOptimization() {
        if (batteryDialogShown || Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return
        val prefs = getSharedPreferences("mallsound", MODE_PRIVATE)
        if (prefs.getBoolean("asked_battery", false)) return
        val power = getSystemService(POWER_SERVICE) as PowerManager
        if (power.isIgnoringBatteryOptimizations(packageName)) return
        batteryDialogShown = true
        prefs.edit().putBoolean("asked_battery", true).apply()
        AlertDialog.Builder(this)
            .setTitle("Supaya lagu tidak berhenti di latar belakang")
            .setMessage(
                "Izinkan MallSound berjalan tanpa batasan baterai. " +
                    "Tanpa ini, HP bisa mematikan pemutaran setelah " +
                    "beberapa menit saat layar mati."
            )
            .setPositiveButton("Izinkan") { _, _ ->
                try {
                    startActivity(
                        Intent(
                            Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                            Uri.parse("package:$packageName")
                        )
                    )
                } catch (_: Exception) {
                    try {
                        startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
                    } catch (_: Exception) {
                        // abaikan
                    }
                }
            }
            .setNegativeButton("Nanti", null)
            .show()
    }

    companion object {
        private const val MALLSOUND_URL = "https://mallz12.my.id"
        private const val REQUEST_NOTIFICATIONS = 1001
        private const val REQUEST_FILE_CHOOSER = 1002
        private const val STATE_POLL_MS = 1500L

        /**
         * Baca lagu yang sedang diputar untuk notifikasi.
         *
         * Urutan sumber: (1) window.__mallsoundState dari kode web,
         * (2) localStorage mallsound_saved_track + mallsound_saved_time
         * yang memang disimpan web sendiri, (3) Media Session API.
         * Sumber (3) saja tidak cukup: Android WebView tidak
         * mengimplementasikan Media Session API, jadi di dalam APK
         * navigator.mediaSession selalu kosong — itulah kenapa
         * notifikasi v1.1/v1.2 macet di "MallSound / Sedang berjalan".
         */
        private val STATE_PROBE_SCRIPT = """
            (function () {
              try {
                var out = {
                  title: '', artist: '', artwork: '',
                  playing: false, playingKnown: false,
                  savedTime: -1, href: location.href
                };
                var st = window.__mallsoundState;
                if (st && st.title) {
                  out.title = st.title;
                  out.artist = st.artist || '';
                  out.artwork = st.coverUrl || st.artwork || '';
                  out.playing = !!st.playing;
                  out.playingKnown = true;
                  return JSON.stringify(out);
                }
                try {
                  var saved = JSON.parse(
                    localStorage.getItem('mallsound_saved_track') || 'null'
                  );
                  if (saved && saved.title) {
                    out.title = saved.title;
                    out.artist = saved.artist || '';
                    out.artwork = saved.coverUrl || '';
                  }
                  var t = parseInt(
                    localStorage.getItem('mallsound_saved_time') || '-1', 10
                  );
                  if (!isNaN(t)) out.savedTime = t;
                } catch (e) {}
                if (!out.title && navigator.mediaSession) {
                  var m = navigator.mediaSession.metadata;
                  if (m && m.title) {
                    out.title = m.title;
                    out.artist = m.artist || '';
                    try {
                      if (m.artwork && m.artwork.length) {
                        out.artwork = m.artwork[m.artwork.length - 1].src || '';
                      }
                    } catch (e) {}
                    out.playing =
                      navigator.mediaSession.playbackState === 'playing';
                    out.playingKnown = true;
                  }
                }
                return JSON.stringify(out);
              } catch (e) { return ''; }
            })();
        """.trimIndent()

        /**
         * Pengganti ekstensi Always Active Window, disuntik sebelum
         * script halaman di frame MallSound dan iframe YouTube.
         */
        private val ALWAYS_ACTIVE_SCRIPT = """
            (function () {
              if (window.__mallSoundAlwaysActive) return;
              window.__mallSoundAlwaysActive = true;
              function define(obj, prop, value) {
                try {
                  Object.defineProperty(obj, prop, {
                    configurable: true,
                    get: function () { return value; }
                  });
                } catch (e) {}
              }
              define(document, 'hidden', false);
              define(document, 'webkitHidden', false);
              define(document, 'visibilityState', 'visible');
              define(document, 'webkitVisibilityState', 'visible');
              try { document.hasFocus = function () { return true; }; } catch (e) {}

              var host = '';
              try { host = location.hostname || ''; } catch (e) {}
              var isYouTube = host.indexOf('youtube') !== -1;
              if (isYouTube) {
                // Pemutar YouTube tidak boleh menerima sinyal "halaman
                // disembunyikan" sama sekali, kalau tidak ia pause
                // sendiri dan lagu berikutnya tidak pernah mulai.
                ['visibilitychange', 'webkitvisibilitychange', 'pagehide', 'freeze']
                  .forEach(function (type) {
                    try {
                      window.addEventListener(type, function (e) {
                        e.stopImmediatePropagation();
                      }, true);
                      document.addEventListener(type, function (e) {
                        e.stopImmediatePropagation();
                      }, true);
                    } catch (e) {}
                  });
              }

              if (host === 'mallz12.my.id' || host === 'accounts.google.com') {
                // Keyboard: beri tahu Android setiap kolom input
                // difokuskan/disentuh, supaya keyboard dimunculkan
                // native. Fokus programatik (autoFocus kolom search)
                // saja tidak memunculkan keyboard di WebView.
                var notifyFocus = function (e) {
                  try {
                    var t = e.target;
                    if (!t) return;
                    var tag = (t.tagName || '').toLowerCase();
                    if (tag === 'input' || tag === 'textarea' ||
                        t.isContentEditable) {
                      if (window.MallSoundBridge) {
                        window.MallSoundBridge.postMessage(
                          JSON.stringify({ type: 'focus' })
                        );
                      }
                    }
                  } catch (err) {}
                };
                document.addEventListener('focusin', notifyFocus, true);
                document.addEventListener('click', notifyFocus, true);
                // Kontrol dari notifikasi Android -> pemutar web.
                window.__mallsoundNativeControl = function (action) {
                  try {
                    if (typeof window.__mallsoundControl === 'function') {
                      window.__mallsoundControl(action);
                      return;
                    }
                  } catch (e) {}
                  try {
                    document.dispatchEvent(
                      new CustomEvent('mallsound-native-control', { detail: action })
                    );
                  } catch (e) {}
                };
                // Lapor judul/artis/status ke notifikasi Android,
                // hanya bila berubah (hemat bangun CPU tiap 2 dtk).
                var lastBridgeReport = '';
                setInterval(function () {
                  try {
                    var ms = navigator.mediaSession;
                    if (!ms || !window.MallSoundBridge) return;
                    var m = ms.metadata;
                    var art = '';
                    try {
                      if (m && m.artwork && m.artwork.length) {
                        art = m.artwork[m.artwork.length - 1].src || '';
                      }
                    } catch (e) {}
                    var report = JSON.stringify({
                      title: m && m.title ? m.title : 'MallSound',
                      artist: m && m.artist ? m.artist : '',
                      artwork: art,
                      playing: ms.playbackState === 'playing'
                    });
                    if (report !== lastBridgeReport) {
                      lastBridgeReport = report;
                      window.MallSoundBridge.postMessage(report);
                    }
                  } catch (e) {}
                }, 2000);
              }
            })();
        """.trimIndent()
    }
}
