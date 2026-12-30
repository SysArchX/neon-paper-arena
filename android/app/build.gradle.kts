import java.io.FileInputStream
import java.util.Properties

plugins {
    id("com.android.application")
}

val repoRoot = rootProject.projectDir.parentFile
val generatedAssetsDir = layout.buildDirectory.dir("generated/wwwAssets")

// The web game lives at the repository root. Copy only the runtime files into
// the APK assets, so docs, tests and the Android project are never packaged.
val syncWebAssets by tasks.registering(Sync::class) {
    from(repoRoot) {
        include("index.html", "favicon.svg", "css/**", "js/**")
    }
    into(generatedAssetsDir.map { it.dir("www") })
}

val keystorePropsFile = rootProject.file("keystore.properties")
val keystoreProps = Properties().apply {
    if (keystorePropsFile.exists()) {
        FileInputStream(keystorePropsFile).use { load(it) }
    }
}
val hasReleaseKeystore = keystorePropsFile.exists() &&
    !keystoreProps.getProperty("storeFile").isNullOrBlank()

android {
    namespace = "com.sysarchx.neonpaper"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.sysarchx.neonpaper"
        minSdk = 26
        targetSdk = 35
        versionCode = 6
        versionName = "1.0.5"
    }

    signingConfigs {
        if (hasReleaseKeystore) {
            create("release") {
                storeFile = rootProject.file(keystoreProps.getProperty("storeFile"))
                storePassword = keystoreProps.getProperty("storePassword")
                keyAlias = keystoreProps.getProperty("keyAlias")
                keyPassword = keystoreProps.getProperty("keyPassword")
                enableV1Signing = true
                enableV2Signing = true
                enableV3Signing = true
                enableV4Signing = false
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            isShrinkResources = false
            isDebuggable = false
            if (hasReleaseKeystore) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
        debug {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    sourceSets.getByName("main") {
        assets.srcDir(generatedAssetsDir)
    }

    packaging {
        resources {
            excludes += setOf(
                "META-INF/*.kotlin_module",
                "META-INF/*.version",
                "META-INF/com/android/build/gradle/app-metadata.properties"
            )
        }
    }

    // Lint is run separately during review; release builds must also work offline
    // on machines without the lint-gradle artifact cached.
    lint {
        checkReleaseBuilds = false
        abortOnError = false
    }
}

tasks.named("preBuild") {
    dependsOn(syncWebAssets)
}
