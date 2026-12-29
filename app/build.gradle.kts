import java.util.Properties
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val githubClientId: String =
    (project.findProperty("CODEFORGE_GITHUB_CLIENT_ID") as String?)?.takeIf { it.isNotBlank() }
        ?: System.getenv("CODEFORGE_GITHUB_CLIENT_ID")
        ?: ""

// Address of your website, without a slash at the end. The app opens <site>/privacy from its Help menu and sends AI reports to <site>/report.
val siteUrl: String =
    ((project.findProperty("CODEFORGE_SITE_URL") as String?)?.takeIf { it.isNotBlank() } ?: System.getenv("CODEFORGE_SITE_URL") ?: "").trimEnd('/')

// Release signing. Two sources, checked in this order; neither belongs in Git:
//   1. environment variables CF_KEYSTORE_FILE, CF_KEYSTORE_PASSWORD, CF_KEY_ALIAS, CF_KEY_PASSWORD (used by CI)
//   2. codeforge-keys/keystore.properties in your home folder, written by tools/release/make-keystore
//      (a keystore.properties next to settings.gradle.kts works too; it is in .gitignore)
val keystoreProps = Properties().apply {
    listOf(File(System.getProperty("user.home"), "codeforge-keys/keystore.properties"), rootProject.file("keystore.properties"))
        .firstOrNull { it.exists() }?.inputStream()?.use { load(it) }
}
fun signing(env: String, prop: String): String? =
    System.getenv(env)?.takeIf { it.isNotBlank() } ?: keystoreProps.getProperty(prop)?.takeIf { it.isNotBlank() }

val uploadKeystore = signing("CF_KEYSTORE_FILE", "storeFile")

android {
    namespace = "dev.codeforge.ide"
    compileSdk = 36
    ndkVersion = "28.2.13676358"          // r28: native code is 16 KB page aligned by default

    defaultConfig {
        applicationId = "dev.codeforge.ide"
        minSdk = 26
        targetSdk = 36
        versionCode = 900                 // raise this for every upload to Google Play
        versionName = "9.0.0"

        buildConfigField("String", "GITHUB_CLIENT_ID", "\"$githubClientId\"")
        buildConfigField("String", "SITE_URL", "\"$siteUrl\"")

        ndk {
            abiFilters += listOf("arm64-v8a", "armeabi-v7a", "x86_64")
        }
        externalNativeBuild {
            cmake {
                arguments += listOf("-DANDROID_STL=none")
            }
        }
    }

    // play = Google Play (no all-files access, HTTPS only, Linux base system packaged in the bundle)
    // full = website / GitHub APK (all-files access, plain http on the LAN, Debian and Ubuntu downloads)
    flavorDimensions += "store"
    productFlavors {
        create("play") {
            dimension = "store"
            isDefault = true
            buildConfigField("String", "CHANNEL", "\"play\"")
            buildConfigField("boolean", "ALL_FILES_ACCESS", "false")
            buildConfigField("boolean", "REMOTE_LINUX", "false")
            buildConfigField("boolean", "ALLOW_CLEARTEXT", "false")
        }
        create("full") {
            dimension = "store"
            buildConfigField("String", "CHANNEL", "\"full\"")
            buildConfigField("boolean", "ALL_FILES_ACCESS", "true")
            buildConfigField("boolean", "REMOTE_LINUX", "true")
            buildConfigField("boolean", "ALLOW_CLEARTEXT", "true")
        }
    }

    externalNativeBuild {
        cmake {
            path = file("src/main/cpp/CMakeLists.txt")
            version = "3.22.1"
        }
    }

    signingConfigs {
        create("release") {
            if (uploadKeystore != null) {
                storeFile = rootProject.file(uploadKeystore)
                storePassword = signing("CF_KEYSTORE_PASSWORD", "storePassword")
                keyAlias = signing("CF_KEY_ALIAS", "keyAlias")
                keyPassword = signing("CF_KEY_PASSWORD", "keyPassword")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            ndk { debugSymbolLevel = "SYMBOL_TABLE" }   // readable native crashes in Play Console
            // Never fall back to the debug key: Google Play rejects it, and people could not update from such an APK.
            signingConfig = if (uploadKeystore != null) signingConfigs.getByName("release") else null
        }
        debug {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
        }
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    packaging {
        jniLibs {
            // proot and its loader must exist as real files in nativeLibraryDir so they can be executed.
            useLegacyPackaging = true
        }
        resources {
            excludes += listOf("**/*.map", "META-INF/LICENSE*", "META-INF/NOTICE*")
        }
    }

    androidResources {
        noCompress += listOf("woff", "ttf", "zip", "gz", "rootfs")
    }

    lint {
        abortOnError = false
        checkReleaseBuilds = false
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
    }
}

// `gradlew releasePlay`: the bundle for Google Play. `gradlew releaseApk`: the APK for the website and GitHub. Both end up in release/.
val versionLabel = android.defaultConfig.versionName
tasks.register<Copy>("releasePlay") {
    group = "release"
    description = "Builds the signed bundle for Google Play into release/"
    dependsOn("bundlePlayRelease")
    from(layout.buildDirectory.dir("outputs/bundle/playRelease")) { include("*.aab") }
    rename { "CodeForge-$versionLabel-play.aab" }
    into(rootProject.layout.projectDirectory.dir("release"))
}
tasks.register<Copy>("releaseApk") {
    group = "release"
    description = "Builds the signed APK for the website and GitHub into release/"
    dependsOn("assembleFullRelease")
    from(layout.buildDirectory.dir("outputs/apk/full/release")) { include("*.apk") }
    rename { "CodeForge-v$versionLabel.apk" }
    into(rootProject.layout.projectDirectory.dir("release"))
}

// A release bundle without the upload key cannot be uploaded: say so at once instead of after the build.
gradle.taskGraph.whenReady {
    val release = allTasks.any { it.project == project && it.name.matches(Regex("(bundle|package)(Play|Full)Release(Bundle)?")) }
    if (release && uploadKeystore == null) {
        throw GradleException(
            "No upload key found. Run tools/release/make-keystore (once), or set CF_KEYSTORE_FILE and the other CF_* variables. See PLAY_STORE.md."
        )
    }
}

dependencies {
    // Only dependency: WebViewAssetLoader (serves bundled assets over https://) and WebMessageListener
    // (origin-restricted JS bridge, so preview iframes can never reach native APIs).
    implementation("androidx.webkit:webkit:1.14.0")
}
