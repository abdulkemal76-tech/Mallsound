package id.mallsound.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.IBinder
import android.os.PowerManager

/**
 * Foreground service pemutaran MallSound.
 *
 * Tugasnya tiga, dan ketiganya wajib ada supaya lagu tidak berhenti /
 * stuck saat aplikasi di latar belakang atau layar mati:
 *
 * 1. Foreground service tipe `mediaPlayback` — Android memperlakukan
 *    proses ini sebagai pekerjaan yang terlihat & disetujui pengguna,
 *    jadi jauh lebih kecil kemungkinan dibunuh sistem dibanding tab
 *    browser biasa.
 * 2. PARTIAL_WAKE_LOCK selama lagu bunyi — CPU tetap bangun saat layar
 *    mati, jadi timer watchdog web, standby pre-roll, dan pergantian
 *    lagu otomatis tetap dieksekusi, bukan membeku sampai aplikasi
 *    dibuka lagi.
 * 3. MediaSession + notifikasi transport — judul/artis tampil di
 *    notifikasi & lock screen, tombol prev/play-pause/next/stop dan
 *    tombol headset/Bluetooth diteruskan ke pemutar web lewat
 *    [controlCallback] yang didaftarkan MainActivity.
 *
 * Status lagu (judul/artis/sedang bunyi) dilaporkan halaman web lewat
 * jembatan MallSoundBridge di MainActivity, lalu diteruskan ke sini
 * melalui [updateState].
 */
class MediaPlaybackService : Service() {

    private var mediaSession: MediaSession? = null
    private var wakeLock: PowerManager.WakeLock? = null

    private var title: String = "MallSound"
    private var artist: String = "Sedang berjalan"
    private var playing: Boolean = false
    private var artworkUrl: String = ""
    private var artworkBitmap: Bitmap? = null
    private val mainHandler = Handler(Looper.getMainLooper())

    override fun onCreate() {
        super.onCreate()
        instance = this
        createNotificationChannel()
        setupMediaSession()
        // Wake lock hanya saat lagu benar-benar bunyi; service yang
        // baru hidup dalam keadaan jeda tidak boleh menahan CPU.
        if (pendingPlaying) acquireWakeLock()
        // Terapkan status terakhir yang dilaporkan sebelum service hidup,
        // supaya notifikasi tidak balik ke tampilan awal generik.
        if (pendingTitle.isNotBlank()) {
            updateState(pendingTitle, pendingArtist, pendingPlaying, pendingArtwork)
        }
        startForegroundWithType(buildNotification())
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_PLAY -> dispatch("play")
            ACTION_PAUSE -> dispatch("pause")
            ACTION_TOGGLE -> dispatch(if (playing) "pause" else "play")
            ACTION_NEXT -> dispatch("next")
            ACTION_PREV -> dispatch("prev")
            ACTION_STOP -> {
                dispatch("stop")
                releaseWakeLock()
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
            }
            else -> startForegroundWithType(buildNotification())
        }
        return START_STICKY
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        if (!playing) {
            releaseWakeLock()
            stopSelf()
        }
        super.onTaskRemoved(rootIntent)
    }

    override fun onDestroy() {
        if (instance === this) instance = null
        releaseWakeLock()
        mediaSession?.isActive = false
        mediaSession?.release()
        mediaSession = null
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    fun updateState(
        newTitle: String,
        newArtist: String,
        newPlaying: Boolean,
        newArtworkUrl: String = ""
    ) {
        val artworkChanged = newArtworkUrl.isNotBlank() && newArtworkUrl != artworkUrl
        val changed = newTitle != title || newArtist != artist ||
            newPlaying != playing || artworkChanged
        title = newTitle.ifBlank { "MallSound" }
        artist = newArtist.ifBlank { "MallSound" }
        playing = newPlaying
        if (newArtworkUrl.isNotBlank()) artworkUrl = newArtworkUrl
        if (playing) acquireWakeLock() else releaseWakeLock()
        updateMediaSession()
        if (changed) {
            getSystemService(NotificationManager::class.java)
                ?.notify(NOTIFICATION_ID, buildNotification())
        }
        if (artworkChanged) fetchArtwork(artworkUrl)
    }

    /** Naikkan resolusi cover supaya notifikasi tidak blur. */
    private fun highResArtwork(url: String): String {
        var result = url
        // iTunes: .../100x100bb.jpg -> 600x600bb
        result = result.replace(Regex("\\d+x\\d+bb"), "384x384bb")
        // YouTube thumbnail kecil -> besar
        result = result
            .replace("/default.jpg", "/hqdefault.jpg")
            .replace("/mqdefault.jpg", "/hqdefault.jpg")
            .replace("=w120-h120", "=w384-h384")
            .replace("=s120", "=s384")
        return result
    }

    /** Unduh cover lagu untuk ikon besar notifikasi + lock screen. */
    private fun fetchArtwork(url: String) {
        Thread {
            try {
                val connection = java.net.URL(highResArtwork(url)).openConnection()
                        as java.net.HttpURLConnection
                connection.connectTimeout = 8000
                connection.readTimeout = 8000
                connection.instanceFollowRedirects = true
                connection.inputStream.use { stream ->
                    val bitmap = BitmapFactory.decodeStream(stream)
                    if (bitmap != null) {
                        mainHandler.post {
                            // Abaikan kalau lagu sudah berganti lagi.
                            if (artworkUrl == url) {
                                artworkBitmap = bitmap
                                updateMediaSession()
                                getSystemService(NotificationManager::class.java)
                                    ?.notify(NOTIFICATION_ID, buildNotification())
                            }
                        }
                    }
                }
            } catch (_: Exception) {
                // Cover gagal dimuat: notifikasi tetap tampil tanpa cover.
            }
        }.start()
    }

    private fun dispatch(action: String) {
        when (action) {
            "play" -> updateState(title, artist, true, artworkUrl)
            "pause", "stop" -> updateState(title, artist, false, artworkUrl)
        }
        controlCallback?.invoke(action)
    }

    private fun setupMediaSession() {
        val session = MediaSession(this, "MallSound")
        session.setCallback(object : MediaSession.Callback() {
            override fun onPlay() = dispatch("play")
            override fun onPause() = dispatch("pause")
            override fun onSkipToNext() = dispatch("next")
            override fun onSkipToPrevious() = dispatch("prev")
            override fun onStop() {
                dispatch("stop")
                releaseWakeLock()
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
            }
        })
        @Suppress("DEPRECATION")
        session.setFlags(
            MediaSession.FLAG_HANDLES_MEDIA_BUTTONS or
                MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS
        )
        session.isActive = true
        mediaSession = session
        updateMediaSession()
    }

    private fun updateMediaSession() {
        val session = mediaSession ?: return
        val metadata = MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, artist)
            .putString(MediaMetadata.METADATA_KEY_ALBUM, "MallSound")
        artworkBitmap?.let { bitmap ->
            metadata.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, bitmap)
            metadata.putBitmap(MediaMetadata.METADATA_KEY_ART, bitmap)
        }
        session.setMetadata(metadata.build())
        val state = if (playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED
        session.setPlaybackState(
            PlaybackState.Builder()
                .setState(state, PlaybackState.PLAYBACK_POSITION_UNKNOWN, 1f)
                .setActions(
                    PlaybackState.ACTION_PLAY or
                        PlaybackState.ACTION_PAUSE or
                        PlaybackState.ACTION_PLAY_PAUSE or
                        PlaybackState.ACTION_SKIP_TO_NEXT or
                        PlaybackState.ACTION_SKIP_TO_PREVIOUS or
                        PlaybackState.ACTION_STOP
                )
                .build()
        )
    }

    private fun buildNotification(): Notification {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_CLEAR_TOP or
                Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val contentIntent = PendingIntent.getActivity(
            this, 0, openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }
        val playPauseIcon = if (playing) {
            android.R.drawable.ic_media_pause
        } else {
            android.R.drawable.ic_media_play
        }
        val playPauseLabel = if (playing) "Jeda" else "Putar"
        builder
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle(title)
            .setContentText(artist)
            .setLargeIcon(artworkBitmap)
            .setContentIntent(contentIntent)
            .setOngoing(playing)
            .setOnlyAlertOnce(true)
            .setCategory(Notification.CATEGORY_TRANSPORT)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .addAction(action(android.R.drawable.ic_media_previous, "Sebelumnya", ACTION_PREV, 1))
            .addAction(action(playPauseIcon, playPauseLabel, ACTION_TOGGLE, 2))
            .addAction(action(android.R.drawable.ic_media_next, "Berikutnya", ACTION_NEXT, 3))
            .addAction(action(android.R.drawable.ic_menu_close_clear_cancel, "Tutup", ACTION_STOP, 4))
        val session = mediaSession
        if (session != null) {
            builder.setStyle(
                Notification.MediaStyle()
                    .setMediaSession(session.sessionToken)
                    .setShowActionsInCompactView(0, 1, 2)
            )
        }
        return builder.build()
    }

    private fun action(icon: Int, label: String, action: String, requestCode: Int): Notification.Action {
        val intent = Intent(this, MediaPlaybackService::class.java).setAction(action)
        val pending = PendingIntent.getService(
            this, requestCode, intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return Notification.Action.Builder(icon, label, pending).build()
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Pemutaran MallSound",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Kontrol lagu MallSound saat berjalan di latar belakang"
                setShowBadge(false)
            }
            getSystemService(NotificationManager::class.java)
                ?.createNotificationChannel(channel)
        }
    }

    private fun startForegroundWithType(notification: Notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun acquireWakeLock() {
        try {
            if (wakeLock == null) {
                val power = getSystemService(Context.POWER_SERVICE) as PowerManager
                wakeLock = power.newWakeLock(
                    PowerManager.PARTIAL_WAKE_LOCK,
                    "MallSound:playback"
                ).apply { setReferenceCounted(false) }
            }
            if (wakeLock?.isHeld != true) wakeLock?.acquire()
        } catch (_: Exception) {
        }
    }

    private fun releaseWakeLock() {
        try {
            if (wakeLock?.isHeld == true) wakeLock?.release()
        } catch (_: Exception) {
        }
    }

    companion object {
        private const val CHANNEL_ID = "mallsound_playback"
        private const val NOTIFICATION_ID = 1201

        const val ACTION_PLAY = "id.mallsound.app.action.PLAY"
        const val ACTION_PAUSE = "id.mallsound.app.action.PAUSE"
        const val ACTION_TOGGLE = "id.mallsound.app.action.TOGGLE"
        const val ACTION_NEXT = "id.mallsound.app.action.NEXT"
        const val ACTION_PREV = "id.mallsound.app.action.PREV"
        const val ACTION_STOP = "id.mallsound.app.action.STOP"

        @Volatile
        private var instance: MediaPlaybackService? = null

        @Volatile
        var controlCallback: ((String) -> Unit)? = null

        fun start(context: Context) {
            val intent = Intent(context, MediaPlaybackService::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }

        @Volatile private var pendingTitle: String = ""
        @Volatile private var pendingArtist: String = ""
        @Volatile private var pendingPlaying: Boolean = false
        @Volatile private var pendingArtwork: String = ""

        fun updateState(
            context: Context,
            title: String,
            artist: String,
            playing: Boolean,
            artworkUrl: String = ""
        ) {
            pendingTitle = title
            pendingArtist = artist
            pendingPlaying = playing
            if (artworkUrl.isNotBlank()) pendingArtwork = artworkUrl
            val service = instance
            if (service != null) {
                service.updateState(title, artist, playing, artworkUrl)
            } else if (playing) {
                start(context)
            }
        }
    }
}
