# MallSound Android (APK)

APK native Kotlin yang memuat `https://mallz12.my.id`, dirancang supaya
lagu **tetap bunyi di latar belakang, ganti lagu otomatis, dan tidak
stuck diam saja** — tanpa Lemur Browser dan tanpa ekstensi
Always Active Window.

- Application ID: `id.mallsound.app`
- Website: `https://mallz12.my.id` (selalu versi terbaru, tidak perlu
  build ulang APK saat web diperbarui)
- Minimum Android: 6.0 (API 23), disarankan Android 10+
- Build lokal: `gradle -p android :app:assembleDebug`

## Kenapa versi sebelumnya stuck

Wrapper lama cuma WebView biasa + notifikasi foreground service.
Begitu aplikasi diminimalkan / layar mati, Chromium menganggap
halaman *hidden*: pemutar YouTube pause, timer dibekukan, dan kode web
sengaja menunda lagu berikutnya sampai tab terlihat lagi
(`PlayerManager.advanceTo`). Hasilnya lagu berhenti, atau habis lalu
diam saja sampai aplikasi dibuka lagi. Di Lemur itu tidak terjadi
karena ekstensi Always Active Window memalsukan `document.hidden`
menjadi `false` di semua frame, termasuk iframe YouTube.

## Cara APK ini menggantikan ekstensi itu

1. **`BackgroundWebView`** — callback visibilitas view/window selalu
   diteruskan sebagai `VISIBLE`, dan `onPause()` WebView tidak pernah
   dijalankan. Chromium tidak menangguhkan media/timer halaman.
2. **Script always-active di document-start** (`MainActivity`) —
   disuntik sebelum script halaman, ke frame MallSound **dan** iframe
   YouTube (`addDocumentStartJavaScript` berjalan di setiap frame yang
   origin-nya cocok): `document.hidden` selalu `false`,
   `visibilityState` selalu `"visible"`, `document.hasFocus()` selalu
   `true`, dan sinyal `visibilitychange`/`pagehide` ke pemutar YouTube
   diblokir. Standby player tetap pre-roll, flip + seek ke 0 +
   unmute lagu berikutnya benar-benar dieksekusi di latar belakang.
3. **`MediaPlaybackService`** — foreground service tipe
   `mediaPlayback` + `PARTIAL_WAKE_LOCK` selama lagu bunyi +
   MediaSession. Judul/artis tampil di notifikasi & lock screen,
   tombol sebelumnya/putar-jeda/berikutnya/tutup dan tombol headset
   diteruskan ke pemutar web.
4. **Tombol Back** memindahkan aplikasi ke latar belakang
   (`moveTaskToBack`), bukan menghancurkan WebView. Menutup total
   lewat tombol **Tutup** di notifikasi.
5. **Kode web mengenali APK** lewat penanda `MallSoundAndroid` di
   User-Agent: aturan tunda lagu berikutnya dan larangan seek saat
   hidden dikecualikan untuk APK (`src/App.tsx`,
   `src/services/players/PlayerManager.ts`), dan web menerima kontrol
   notifikasi lewat `window.__mallsoundControl`.

## Build APK lewat GitHub (tanpa PC)

1. Push perubahan folder `android/` **dan** `src/App.tsx` +
   `src/services/players/PlayerManager.ts` ke repo. Push `src/`
   membuat Vercel men-deploy ulang web (perlu, supaya web mengenali
   APK); push `android/` otomatis memicu workflow build APK.
2. Atau manual: tab **Actions** → **Build MallSound Android APK** →
   **Run workflow**.
3. Setelah selesai, unduh artifact `MallSound-debug-apk`, ekstrak,
   pasang `app-debug.apk` di HP.

## Setelah terpasang, wajib sekali saja

1. Izinkan **notifikasi** saat diminta (untuk kontrol lagu).
2. Izinkan **berjalan tanpa batasan baterai** saat diminta. Kalau
   terlewat: Pengaturan HP → Aplikasi → MallSound → Baterai →
   **Tanpa batasan / Tidak dibatasi**. Di Xiaomi/Redmi juga aktifkan
   **Mulai otomatis (Autostart)** untuk MallSound.
3. Login di dalam APK (sesi login Lemur tidak ikut pindah). Login
   email pasti jalan; login Google bisa ditolak Google karena ini
   WebView — itu batasan Google, bukan bug APK.

## Checklist tes di HP

1. Putar lagu → tekan **Home** → buka aplikasi lain: lagu tetap bunyi.
2. **Matikan layar** 1 lagu penuh: lagu berikutnya mulai sendiri dari
   awal, tidak diam, tidak mulai dari tengah.
3. Dari notifikasi/lock screen: jeda, putar, berikutnya, sebelumnya.
4. Tekan **Back** di halaman utama: aplikasi ke latar belakang, lagu
   tetap bunyi. Buka lagi dari ikon/notifikasi: posisi lagu lanjut,
   tidak reload dari awal.
5. Biarkan 15–30 menit layar mati: kalau berhenti di tengah, hampir
   selalu penyebabnya batasan baterai HP (lihat langkah wajib di atas).

## Batasan yang jujur

- Ini tetap pemutar web (iframe YouTube resmi) di dalam shell native,
  bukan pemutar native Media3 dengan stream audio sendiri. Semua
  lapis di atas membuat perilaku latar belakangnya setara tab Lemur +
  ekstensi, tapi perubahan kebijakan YouTube/WebView di masa depan
  bisa memengaruhinya, dan hasil akhir tetap harus dibuktikan di HP
  kamu (merek/ROM sangat berpengaruh).
- Jangan swipe MallSound dari Recent Apps saat ingin lagu lanjut;
  pakai Home/Back. Menutup total pakai tombol Tutup di notifikasi.
- APK debug untuk pemakaian sendiri (sideload). Untuk Play Store
  perlu APK/AAB release bertanda tangan + penyesuaian kebijakan.
