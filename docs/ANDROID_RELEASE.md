# Android app — release build and Google Play

The Android app is a native shell (Capacitor 8) that opens the hosted site
(`https://time-to-match-web.onrender.com`). Everything users see comes from the site, so most
fixes ship with a normal deploy. A new Android build is needed only for native changes
(permissions, icons, notification setup, Capacitor version).

## How a build is made

GitHub → Actions → **Android APK** → **Run workflow** (on `main`). About 10 minutes.

1. `mobile/scripts/prepare-web.mjs` creates `mobile/www/`: the Kairo start / offline screen
   (copy of `public/offline.html` with the site address written in).
2. `npx cap add android` creates the native project; `mobile/scripts/configure-android.mjs`
   then sets everything that makes it a release build (see below).
3. Gradle builds the **release** APK (and the **AAB** when the upload key is set).
4. The "Verify package" step fails the build if the APK is debuggable, allows backups or plain
   HTTP, does not target SDK 36, contains unexpected permissions, is debug-signed while the upload
   key is set, or contains anything that looks like a private key.
5. Results: workflow artifact `Kairo-android-<n>` and the pre-release **android-latest**
   (`Kairo.apk`, `Kairo.aab` with the upload key, and `TimeToMatch.apk` — the old file name, so
   earlier links keep working).

## What the release build sets

| Item | Value |
|---|---|
| Capacitor | 8.6.2 (exact versions in `mobile/package.json`) |
| `targetSdkVersion` / `compileSdk` | 36 (Google Play requirement since 31 Aug 2026) |
| `minSdkVersion` | 24 (Android 7.0) |
| Debuggable / WebView debugging | off (`debuggable false`, `webContentsDebuggingEnabled: false`) |
| Backups | `allowBackup="false"`, backup / device-transfer rules exclude all app data (the login session lives in WebView storage) |
| Network | HTTPS only (`usesCleartextTraffic="false"`, network security config: system CAs only) |
| Permissions | `INTERNET`, `ACCESS_COARSE_LOCATION`, `POST_NOTIFICATIONS` (+ Firebase's own `WAKE_LOCK`, `ACCESS_NETWORK_STATE`, `c2dm.RECEIVE`) |
| Removed | `CAMERA`, `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS`, `ACCESS_FINE_LOCATION`, `AD_ID` |
| Version | `versionCode` = workflow run number, `versionName` = `1.0.<run>` |

Why these permissions:
- **Approximate location** — distances to other people ("3 km"). Other people only ever get a
  point inside a ~2 km cell (`server/geo/fuzz.ts`), so precise location is not needed;
  `MainActivity` asks for approximate location only.
- **Notifications** — likes, matches, messages (Android 13+ asks the user once).
- **No camera permission** — the verification selfie and photo uploads open the system camera /
  gallery app through the file chooser, which needs no permission in the app.
- **No microphone** — the site has no voice or video calls.

Links: only the app's own host opens inside the app (with the native bridge). Every other link
opens in the system browser. When there is no internet or the server does not answer, the app
shows the Kairo offline screen (`server.errorPath`), which retries by itself.

## Signing for Google Play (one time)

Google Play needs the AAB signed with **your upload key**. Google then signs the app for users
with its own key (Play App Signing). If the upload key is ever lost, it can be reset in Play
Console — so it is not catastrophic, but keep it private.

1. Create the key on a computer with Java (Android Studio includes it):
   ```bash
   keytool -genkeypair -v -keystore kairo-upload.jks -alias kairo-upload \
     -keyalg RSA -keysize 4096 -validity 10000 -storetype JKS
   ```
   Remember the password(s). Keep `kairo-upload.jks` somewhere safe (not in the repository).
2. Base64 of the file:
   - macOS: `base64 -i kairo-upload.jks | pbcopy` (copies it)
   - Linux: `base64 -w0 kairo-upload.jks`
   - Windows PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("kairo-upload.jks")) | Set-Clipboard`
3. GitHub → repository → Settings → Secrets and variables → Actions → New repository secret:

   | Name | Value |
   |---|---|
   | `ANDROID_KEYSTORE_BASE64` | the base64 text from step 2 |
   | `ANDROID_KEYSTORE_PASSWORD` | keystore password |
   | `ANDROID_KEY_ALIAS` | `kairo-upload` |
   | `ANDROID_KEY_PASSWORD` | key password (the same one unless you chose another) |

4. Run the **Android APK** workflow. `Kairo.aab` appears in the release.

Without these secrets the workflow still builds a release APK (not debuggable, all of the
above), signed with the repository's public debug key so test builds install over each other.
Such a build is **not** for Google Play and no AAB is produced.

**Changing from the debug key to the upload key changes the app signature**: a phone with the
old test APK must uninstall it once before installing the upload-key build (Android refuses an
update signed with a different key). Builds from Google Play are signed by Google and also need
the test APK removed first.

## Google Play Console checklist (dating app)

- **App category**: Dating. **Target audience**: 18+ only. Turn on **Restrict minor access**
  (required for dating apps).
- **Child safety standards** (required for Social and Dating apps): standards URL
  `https://time-to-match-web.onrender.com/child-safety`; name a child-safety **point of contact**
  in Play Console; self-certify compliance (reporting confirmed CSAM to NCMEC / authorities).
  In-app reporting exists (Report on profiles, chats and blind dates).
- **Data safety → Data deletion**: delete-account URL
  `https://time-to-match-web.onrender.com/delete-account`; users can delete the account in the app
  (Profile → Settings → Security → Delete account).
- **Privacy policy URL**: `https://time-to-match-web.onrender.com/privacy`.
- **Data safety form** (what the app collects): e-mail, name, date of birth, gender, photos,
  approximate location, messages in the app, app interactions; shared with no third parties for
  advertising; data encrypted in transit; users can request deletion. No advertising ID.
- **User-generated content**: report and block exist on profiles and chats; moderators review
  reports in `/admin`.
- **Payments**: the Android app does not sell anything (web checkout is switched off inside the
  app). Selling Premium in the app later requires Google Play Billing.
- **Content rating** questionnaire: dating / user interaction / shares location (approximate).
- **Store listing**: name **Kairo**, the approved Kairo icon (512×512: `public/icons/icon-512.png`),
  phone screenshots.

## Notifications in the Android app

Needs Firebase (`docs/NOTIFICATIONS_SETUP.md`, section 2): repository secret
`GOOGLE_SERVICES_JSON` (checked in the build: it must be for `com.timetomatch.app`) and
`FIREBASE_SERVICE_ACCOUNT` on Render. `GET /api/push/config` answers `"nativePush": true` once the
server can send to Android. In the app: Settings → Notifications → "Send a test notification".
