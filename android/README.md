# MallSound Android

Native Kotlin Android wrapper for the MallSound web player.

- Application ID: `id.mallsound.app`
- Website loaded: `https://mallz12.my.id`
- Minimum Android: 6.0 (API 23)
- Build: `gradle -p android :app:assembleDebug`

## APK build in GitHub

Open the repository's **Actions** tab, select **Build MallSound Android APK**, then choose **Run workflow**. When the run finishes, download the `MallSound-debug-apk` artifact and extract `app-debug.apk`.

A push changing files under `android/` also triggers the workflow automatically.

## Important playback limitation

This first version is a native WebView shell with a foreground service. It does not replace the website's playback engine with a native Android media player. Android may still suspend WebView JavaScript in the background, and YouTube iframe playback has additional background-start restrictions. Therefore this build must be tested on a real Android device; uninterrupted background playback and automatic next-track behavior are not guaranteed by the wrapper alone.

The website already has Media Session handling and an audio playback layer. A later native-player integration should connect those existing controls to Android Media3 and use a supported audio stream source. Do not treat the foreground notification as proof that every web playback source can continue in the background.
