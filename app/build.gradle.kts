plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "de.krisenplan.dartstv"
    compileSdk = 35

    defaultConfig {
        applicationId = "de.krisenplan.dartstv"
        minSdk = 23
        targetSdk = 35
        versionCode = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()
        versionName = "1.0." + (System.getenv("GITHUB_RUN_NUMBER") ?: "0")
    }

    // Fester Schlüssel: so lässt sich jede neue Version über die alte installieren,
    // ohne dass Adresse und Anmeldung verloren gehen.
    signingConfigs {
        create("dartstv") {
            storeFile = file("darts-tv.keystore")
            storePassword = "dartstv"
            keyAlias = "dartstv"
            keyPassword = "dartstv"
        }
    }

    buildTypes {
        getByName("debug") { signingConfig = signingConfigs.getByName("dartstv") }
        getByName("release") {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("dartstv")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}
