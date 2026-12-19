import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Tanda tangan TETAP MallSound: keystore persisten di ../../signing/ supaya
// update APK selalu menimpa versi lama tanpa copot dulu. Jangan ganti.
val signingProps = Properties().apply {
    val f = rootProject.file("../signing/signing.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}

android {
    namespace = "id.mallsound.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "id.mallsound.app"
        minSdk = 23
        targetSdk = 35
        versionCode = 25
        versionName = "1.9.4"
    }

    signingConfigs {
        create("mallsound") {
            storeFile = rootProject.file("../signing/mallsound.keystore")
            storePassword = signingProps.getProperty("storePassword")
            keyAlias = signingProps.getProperty("keyAlias")
            keyPassword = signingProps.getProperty("keyPassword")
        }
    }

    buildTypes {
        debug {
            signingConfig = signingConfigs.getByName("mallsound")
        }
        release {
            signingConfig = signingConfigs.getByName("mallsound")
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    // addDocumentStartJavaScript + addWebMessageListener:
    // suntik script always-active ke frame utama DAN iframe YouTube
    // sebelum script halaman jalan (pengganti ekstensi Lemur).
    implementation("androidx.webkit:webkit:1.12.1")
}
