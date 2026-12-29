# Building CodeForge

## What you need
- Android Studio (it brings a JDK), or JDK 17 or newer
- Android SDK: platform 36, NDK 28.2.13676358, CMake 3.22.1
- Internet access for the first build (Gradle 8.13, Android Gradle plugin 8.13.2, Kotlin 2.2, `androidx.webkit` 1.14.0)

## Build
Open the folder in Android Studio and press Run, or:

```sh
echo "sdk.dir=/path/to/Android/Sdk" > local.properties   # Android Studio does this for you
./gradlew assembleFullDebug      # app/build/outputs/apk/full/debug/     to try things out
./gradlew releasePlay            # release/CodeForge-<version>-play.aab  for Google Play
./gradlew releaseApk             # release/CodeForge-v<version>.apk      for the website and GitHub
```

There are two versions of the app, `play` and `full`. What differs is in [PLAY_STORE.md](PLAY_STORE.md#two-versions). In Android Studio you pick one under *Build Variants*.

Release builds need your upload key. `tools/release/make-keystore` (.bat or .sh) creates it once, outside of the project. Everything about Google Play is in [PLAY_STORE.md](PLAY_STORE.md).

## Settings for the build
In `gradle.properties`, as `-P…`, or as an environment variable:

| Name | Meaning |
|---|---|
| `CODEFORGE_SITE_URL` | Your website. The app opens `<site>/privacy` and sends "Report this reply" to `<site>/report`. |
| `CODEFORGE_GITHUB_CLIENT_ID` | Client id of a GitHub OAuth app with **Device Flow enabled** (no secret needed). Without it people can paste an id in *Settings → GitHub* or use a personal access token. |

## GitHub Actions
- `.github/workflows/android.yml` builds a debug APK of both versions on every push.
- `.github/workflows/play-release.yml` builds the signed bundle for Google Play when you start it.

## Work on the interface without Android
The whole front end is in `app/src/main/assets/www` (plain ES modules, no build step).
```sh
cd tools/devhost && npm install     # first time
node server.js                      # http://127.0.0.1:8780, emulates the Android side on your computer
```
`CF_CHANNEL=play node server.js` shows the Google Play version. To refresh the vendored libraries (Monaco, xterm, isomorphic-git, Prettier …): `cd tools && node vendor.mjs`.

## Web version
```sh
tools/web/build.sh                  # web-dist/: a copy of the interface plus manifest and service worker
cd web-dist && python3 -m http.server 8790
```
Put `web-dist/` on any static host with HTTPS to get an installable app that works offline. It uses `core/webhost.js` instead of the Android side. Git, AI and Open VSX requests are subject to the browser's CORS rules; for Git hosts that block them you can set a proxy you trust: `localStorage.setItem("cf.corsProxy", "https://your-proxy.example")`. Access tokens pass through it, so host your own.

## Tests
They need [Playwright](https://playwright.dev) and run in headless Chromium.
```sh
sh tools/e2e/run-all.sh             # every suite; or name some: run-all.sh core v90
node tools/release/check-play.mjs   # Google Play rules
```
`tools/e2e/web.js` tests the web version, `tools/e2e/site.js` the website (see DEPLOY.md).

## Pictures
```sh
node tools/e2e/product-shots.js shots                # screenshots from the real interface
node tools/e2e/guide-shots.js                        # the guide on the website
python3 website/scripts/site-images.py shots         # website and README
node tools/release/store-graphics.js shots           # Google Play listing
```
