package id.mallsound.app

import android.content.Context
import android.util.AttributeSet
import android.view.View
import android.webkit.WebView

/**
 * WebView yang tidak pernah melaporkan dirinya sebagai "hidden" ke Chromium.
 *
 * Ini pengganti peran ekstensi "Always Active Window" di Lemur Browser,
 * tapi di level native: Chromium menangguhkan media + timer untuk
 * WebContents yang dianggap tidak terlihat. Android WebView menurunkan
 * status terlihat itu dari callback visibilitas view/window, jadi saat
 * aplikasi diminimalkan atau layar dimatikan, halaman dianggap hidden,
 * pemutar YouTube berhenti, dan lagu berikutnya tidak pernah mulai
 * (stuck diam saja).
 *
 * Dengan menelan callback tersebut dan selalu meneruskan VISIBLE,
 * halaman MallSound + iframe YouTube tetap dianggap terlihat, sehingga:
 *  - lagu yang sedang jalan terus bunyi di latar belakang,
 *  - standby player tetap pre-roll lagu berikutnya,
 *  - saat lagu habis, flip/seek/unmute ke lagu berikutnya benar-benar
 *    dieksekusi (tidak ditunda menunggu tab terlihat lagi).
 *
 * WebView ini sendiri tidak membuat proses tetap hidup; itu tugas
 * MediaPlaybackService (foreground service mediaPlayback + wake lock).
 */
class BackgroundWebView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0
) : WebView(context, attrs, defStyleAttr) {

    /** Dipanggil saat window disembunyikan (minimize, layar mati). */
    override fun onWindowVisibilityChanged(visibility: Int) {
        super.onWindowVisibilityChanged(View.VISIBLE)
    }

    /** Dipanggil saat view ini / ancestor-nya berubah visibilitas. */
    override fun onVisibilityChanged(changedView: View, visibility: Int) {
        super.onVisibilityChanged(changedView, View.VISIBLE)
    }

    override fun setVisibility(visibility: Int) {
        super.setVisibility(View.VISIBLE)
    }

    /**
     * Jangan biarkan WebView masuk keadaan "paused" saat Activity
     * berhenti. pauseTimers() global juga tidak pernah dipanggil dari
     * MainActivity, jadi setInterval watchdog di web tetap jalan.
     */
    override fun onPause() {
        // Sengaja kosong: pemutaran latar belakang adalah fitur utama APK ini.
    }
}
