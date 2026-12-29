# Publishing CodeForge on Google Play

Follow the steps from top to bottom. Texts to paste are in grey boxes. Google's forms change now and then; if a question here is missing or worded differently, answer it from the facts in "What the app does with data".

## 1. Before you build (once)

1. **Put the website online**, see [DEPLOY.md](DEPLOY.md). Use Netlify, the Node server or Docker: they accept the AI reports the app sends to `/report`. A purely static host such as GitHub Pages does not; there the app offers to send the report by e-mail or a messenger instead, which is weaker for Google's AI policy.
   Before you build the site, fill in `developerName` and `contactEmail` in `website/public/site-config.js`. They appear on the privacy policy page.
2. **Tell the app the address**: in `gradle.properties` set `CODEFORGE_SITE_URL=https://your-site.example` (no slash at the end).
3. **Create your upload key**: double-click `tools\release\make-keystore.bat` (Mac, Linux: `sh tools/release/make-keystore.sh`). It creates the folder `codeforge-keys` in your home folder, outside of the project. **Copy that folder to a second safe place.**
4. **Decide on the app id.** It is `dev.codeforge.ide` in `app/build.gradle.kts` (`applicationId`). It can never change after the first upload. It is best if it belongs to a domain or name of yours.

## 2. Build and try it

1. Double-click `tools\release\build-play.bat` (Mac, Linux: `sh tools/release/build-play.sh`). It checks the project against Google's rules, then builds `release/CodeForge-9.0.0-play.aab`. It needs Android Studio (platform 36, NDK 28.2.13676358 and CMake 3.22.1; Android Studio offers to install what is missing).
   Without a computer that can build: use the GitHub workflow, see the end of this page.
2. **Try it on a real phone first.** In Android Studio choose the build variant `playRelease`, press Run, and go through this list:
   - the tour, a new "Web page" project, ▶ shows the page
   - Terminal → set up Linux, then `pkg install nodejs`, `node -v`
   - keyboard: the last line of code stays visible; the Back button closes a dialog, the drawer, the Agents window, and only then the app
   - Agents window with your API key: allow a change, undo it
   - "Report this reply" under an AI answer says "Your report was sent"
   - switch to another app for two minutes: the terminal is still running and the notification has a Stop button
   - rotate the phone; use the light and the dark theme

## 3. Create the app in Play Console

| Field | Answer |
|---|---|
| App name | from `fastlane/metadata/android/en-US/title.txt` |
| Default language | English (United States) |
| App or game, price | App, Free (a free app can never become a paid one) |
| Category | Tools |

**Play App Signing** is switched on with the first upload. Keep it: Google holds the app key, you keep the upload key.

**Store listing.** Everything is in `fastlane/metadata/android/en-US/`:

| Play Console | File | Limit |
|---|---|---|
| App name | `title.txt` | 30 characters |
| Short description | `short_description.txt` | 80 characters |
| Full description | `full_description.txt` | 4,000 characters |
| App icon | `images/icon.png` | 512 × 512 |
| Feature graphic | `images/featureGraphic.png` | 1024 × 500 |
| Phone screenshots | `images/phoneScreenshots/1.png` to `8.png` | 2 to 8 |
| Tablet screenshots | `images/sevenInchScreenshots/`, `images/tenInchScreenshots/` | up to 8 each |
| Release notes | `changelogs/900.txt` | 500 characters |

## 4. App content forms

**Privacy policy:** `https://your-site.example/privacy` (also in the app: Help → Privacy Policy).

**App access:** "All functionality is available without special access". If Google wants to test the AI features, add an instruction with an API key made for this purpose that has a low spending limit.

**Ads:** No.

**Content rating:** category "Utility, Productivity, Communication, or Other". No violence, sexual content, language, drugs or gambling. Users do not communicate with each other through the app. The app gives access to the open internet (preview, terminal): answer Yes if asked. Generative AI: Yes if asked.

**Target audience:** 13 and over. Do not include ages under 13; that would add the Families rules.

**News, health, financial features, government:** No.

### Foreground service

The form appears because of `FOREGROUND_SERVICE_SPECIAL_USE`.

Type: Special use. Description:

```
CodeForge is a code editor with a terminal. When the user starts a terminal session, a local development server or a task for a coding agent, a foreground service keeps it running while the user looks something up in another app. Interrupting it would end the user's shell session or build and lose work. The service starts only through these user actions, shows a notification with a Stop button the whole time, and ends when the last session ends. No other foreground service type describes an interactive terminal session.
```

You also need a **short video** (unlisted on YouTube is fine). Record the phone's screen: open the terminal, start `ping localhost` or a dev server, go to the home screen, pull down the notification, return to the app (still running), pull down again and tap Stop.

### Data safety

Google counts data as "collected" when it leaves the device, no matter whether it goes to you or someone else. A transfer to a third party that the user starts and expects does not have to be listed as "shared".

*What the app does with data*
- No ads, no analytics, no crash reports to a server, no accounts of its own.
- AI features send prompts, and the files the user or the agent uses, to the AI service the user chose, with the user's own key.
- "Report this reply" sends the reason, note, reply, model name and app version to your website.
- Git sends commits (with the name and e-mail address the user typed in) to the user's Git host.

*Suggested answers*

| Question | Answer |
|---|---|
| Does your app collect or share any of the required user data types? | Yes |
| Is all of the user data encrypted in transit? | Yes |
| Do you provide a way for users to request that their data is deleted? | Yes: the contact address in the privacy policy |
| Files and docs | Collected, not shared, optional. Purpose: App functionality |
| App activity → Other user-generated content (prompts, reports) | Collected, not shared, optional. Purpose: App functionality |
| Personal info → Name, Email address (Git commits) | Collected, not shared, optional. Purpose: App functionality |
| Everything else | Not collected |

You sign this form, so read it once with your own eyes, and change it when you add a feature or a library.

## 5. Test, then publish

1. **Internal testing** → create a release, upload the `.aab`, paste the release notes, add your own address as tester. Install it from the Play Store and repeat the list from step 2.
2. **Closed testing.** If yours is a *personal* developer account created after 13 November 2023, Google requires a closed test with at least 12 testers who stay opted in for 14 days in a row before you may apply for production. Invite more than 12; people drop out. ([Google's page](https://support.google.com/googleplay/android-developer/answer/14151465))
3. **Pre-launch report**: look at it after the first upload. Google runs the app on real devices there.
4. **Production** → start with a staged rollout, for example 20 %, and raise it when the crash rate stays low.
5. When the page is live, set `playStoreUrl` in `website/public/site-config.js` and build the site again: every download button then leads to Google Play.

**Next versions:** raise `versionCode` and `versionName` in `app/build.gradle.kts`, add `changelogs/<versionCode>.txt`, build, upload.

## The checklist, point by point

| Requirement | Status |
|---|---|
| Android App Bundle | `gradlew releasePlay` builds it |
| Target API 36, compile SDK 36 | done |
| 64-bit code, 16 KB pages | done, checked by `check-play.mjs` |
| Version code and name | 900, 9.0.0 |
| R8 and resource shrinking, not debuggable | done |
| Edge-to-edge, predictive Back | done |
| Key outside of the repository | `codeforge-keys` in your home folder |
| Play App Signing | you switch it on with the first upload |
| HTTPS only | done in the Google Play version; `localhost` stays possible for previews |
| No downloaded code (.dex, .jar, .so) | the app loads none; Linux is part of the bundle. See "Points a reviewer may ask about" |
| Exported components, immutable PendingIntents | done |
| No secrets in the code, WebView without file access | done |
| Only necessary permissions | no "All files access"; storage permission only up to Android 10 |
| Keys and tokens encrypted | Android Keystore |
| AI content can be reported inside the app | "Report this reply" |
| Privacy policy, Data safety, rating, audience, access | texts above, you enter them |
| Store texts and images | in `fastlane/` |
| Play Integrity API | not used: it needs a server that checks the result, and CodeForge has no accounts, purchases or online content to protect |

## Points a reviewer may ask about

- **"Your app downloads executable code."** In the terminal, *the user* can install Linux programs with `pkg install`, `npm` or `pip`, as in Acode and other terminals on Google Play. CodeForge itself downloads no code and the base system is part of the bundle. This is the point with the highest risk, because the decision is Google's. Suggested reply:
  ```
  CodeForge is a development environment. The Linux base system is part of the app bundle. The app itself never downloads or loads dex, jar or native code. Users can type commands in a terminal and install packages from the Alpine Linux repositories for their own projects. These run as separate processes in a user-space environment inside the app's private storage and do not change the app.
  ```
- **"Extensions."** Extensions from Open VSX are JavaScript that runs in a sandboxed web worker inside the WebView, without access to Android's APIs.
- **Name.** Search Google Play for "CodeForge" before you publish. If another developer uses the name for a similar app, change `title.txt` and the app label.

## Two versions

| | Google Play (`play`) | Website and GitHub (`full`) |
|---|---|---|
| Build | `gradlew releasePlay` → `.aab` | `gradlew releaseApk` → `.apk` |
| Open folders | system folder picker, then "Save back" | also "All files access" |
| Linux | Alpine, part of the app | Alpine, Debian or Ubuntu as downloads |
| Plain `http` to other devices (for example Ollama in your Wi-Fi) | no | yes |

They have different signatures: Google signs one, you sign the other. A phone cannot update one with the other. People who switch export their projects first (File → Transfer to another CodeForge).

## Building on GitHub instead

`.github/workflows/play-release.yml` builds the same signed bundle.

1. Settings → Secrets and variables → Actions → *Secrets*: `UPLOAD_KEY_PASSWORD` (the `storePassword` line of `keystore.properties`) and `UPLOAD_KEY_BASE64`. For the second one run this in PowerShell, then paste:
   ```powershell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\codeforge-keys\upload-key.jks")) | Set-Clipboard
   ```
2. Same page → *Variables*: `CODEFORGE_SITE_URL`.
3. Actions → Google Play release → Run workflow. The `.aab` is under Artifacts.
