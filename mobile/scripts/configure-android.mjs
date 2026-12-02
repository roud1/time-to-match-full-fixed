#!/usr/bin/env node
/**
 * Run after `npx cap add android`. Turns the generated project into the shipped app:
 *  - permissions: only what the site uses (approximate location, notifications); no camera /
 *    microphone / precise location (photos are taken through the system camera app, which needs
 *    no permission; distances need only approximate location);
 *  - no backups of app data (the WebView keeps the login session — it must not land in cloud
 *    backups or move to another phone), no plain-HTTP traffic, no advertising ID;
 *  - MainActivity asks for approximate location only (Capacitor's default asks for precise too);
 *  - release signing from environment variables (GitHub secrets), falling back to the repository's
 *    debug key only for test builds that are not for Google Play;
 *  - version from CI, portrait orientation, launcher icons, notification icon.
 */
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..")
const appDir = path.join(root, "android", "app")
const mainDir = path.join(appDir, "src", "main")
const manifestPath = path.join(mainDir, "AndroidManifest.xml")
if (!fs.existsSync(manifestPath)) {
  console.error("android project not found — run `npx cap add android` first")
  process.exit(1)
}

function write(rel, text) {
  const file = path.join(mainDir, rel)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text)
}

function mustReplace(text, from, to, what) {
  if (!text.includes(from)) {
    console.error(`configure-android: cannot find ${what} in the generated project`)
    process.exit(1)
  }
  return text.replace(from, to)
}

// ── Manifest ────────────────────────────────────────────────────────────────────────────────
let xml = fs.readFileSync(manifestPath, "utf8")

if (!xml.includes("xmlns:tools=")) {
  xml = mustReplace(
    xml,
    'xmlns:android="http://schemas.android.com/apk/res/android"',
    'xmlns:android="http://schemas.android.com/apk/res/android"\n    xmlns:tools="http://schemas.android.com/tools"',
    "<manifest> namespace"
  )
}

xml = mustReplace(xml, 'android:allowBackup="true"', 'android:allowBackup="false"', "android:allowBackup")
if (!xml.includes("android:dataExtractionRules")) {
  xml = mustReplace(
    xml,
    'android:allowBackup="false"',
    [
      'android:allowBackup="false"',
      '        android:fullBackupContent="@xml/backup_rules"',
      '        android:dataExtractionRules="@xml/data_extraction_rules"',
      '        android:usesCleartextTraffic="false"',
      '        android:networkSecurityConfig="@xml/network_security_config"',
    ].join("\n"),
    "application attributes"
  )
}

const perms = ["android.permission.ACCESS_COARSE_LOCATION", "android.permission.POST_NOTIFICATIONS"]
// Never shipped, even if a library asks for them (merged manifest is checked in CI).
const removed = [
  "android.permission.ACCESS_FINE_LOCATION",
  "android.permission.CAMERA",
  "android.permission.RECORD_AUDIO",
  "android.permission.MODIFY_AUDIO_SETTINGS",
  "com.google.android.gms.permission.AD_ID",
]
let add = ""
for (const p of perms) {
  if (!xml.includes(`"${p}"`)) add += `    <uses-permission android:name="${p}" />\n`
}
for (const p of removed) {
  if (!xml.includes(`"${p}"`)) add += `    <uses-permission android:name="${p}" tools:node="remove" />\n`
}
if (add) xml = mustReplace(xml, "</manifest>", `${add}</manifest>`, "</manifest>")

if (!xml.includes("screenOrientation")) {
  xml = mustReplace(
    xml,
    'android:name=".MainActivity"',
    'android:name=".MainActivity"\n            android:screenOrientation="portrait"',
    "MainActivity"
  )
}

// Notifications (Firebase): Kairo icon and accent instead of a white square.
if (!xml.includes("default_notification_icon")) {
  xml = mustReplace(
    xml,
    "    </application>",
    [
      '        <meta-data android:name="com.google.firebase.messaging.default_notification_icon" android:resource="@drawable/ic_stat_kairo" />',
      '        <meta-data android:name="com.google.firebase.messaging.default_notification_color" android:resource="@color/kairo_accent" />',
      '        <meta-data android:name="com.google.firebase.messaging.default_notification_channel_id" android:value="luvia_default" />',
      "    </application>",
    ].join("\n"),
    "</application>"
  )
}
fs.writeFileSync(manifestPath, xml)

// ── Resources ───────────────────────────────────────────────────────────────────────────────
write(
  "res/xml/backup_rules.xml",
  `<?xml version="1.0" encoding="utf-8"?>
<!-- Android 11 and older: nothing of the app is backed up (login session lives in WebView data). -->
<full-backup-content>
    <exclude domain="root" path="." />
    <exclude domain="file" path="." />
    <exclude domain="database" path="." />
    <exclude domain="sharedpref" path="." />
    <exclude domain="external" path="." />
</full-backup-content>
`
)
write(
  "res/xml/data_extraction_rules.xml",
  `<?xml version="1.0" encoding="utf-8"?>
<!-- Android 12+: no cloud backup and no device-to-device transfer of app data. -->
<data-extraction-rules>
    <cloud-backup>
        <exclude domain="root" path="." />
        <exclude domain="file" path="." />
        <exclude domain="database" path="." />
        <exclude domain="sharedpref" path="." />
        <exclude domain="external" path="." />
    </cloud-backup>
    <device-transfer>
        <exclude domain="root" path="." />
        <exclude domain="file" path="." />
        <exclude domain="database" path="." />
        <exclude domain="sharedpref" path="." />
        <exclude domain="external" path="." />
    </device-transfer>
</data-extraction-rules>
`
)
write(
  "res/xml/network_security_config.xml",
  `<?xml version="1.0" encoding="utf-8"?>
<!-- HTTPS only; trust the system certificate store only (no user-installed CAs). -->
<network-security-config>
    <base-config cleartextTrafficPermitted="false">
        <trust-anchors>
            <certificates src="system" />
        </trust-anchors>
    </base-config>
</network-security-config>
`
)
write(
  "res/values/kairo_colors.xml",
  `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="kairo_accent">#C9B8FF</color>
    <color name="kairo_background">#0E0B14</color>
</resources>
`
)
// Status-bar notification icon: a plain white heart (Android tints it; colour icons show as a blob).
write(
  "res/drawable/ic_stat_kairo.xml",
  `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="24"
    android:viewportHeight="24">
    <path
        android:fillColor="#FFFFFFFF"
        android:pathData="M12,21.35l-1.45,-1.32C5.4,15.36 2,12.28 2,8.5 2,5.42 4.42,3 7.5,3c1.74,0 3.41,0.81 4.5,2.09C13.09,3.81 14.76,3 16.5,3 19.58,3 22,5.42 22,8.5c0,3.78 -3.4,6.86 -8.55,11.54L12,21.35z" />
</vector>
`
)

// Start screen: dark Kairo background instead of Capacitor's white one (Android 12+ shows the
// app icon on this colour; older versions show drawable*/splash.png from resources/).
const stylesPath = path.join(mainDir, "res", "values", "styles.xml")
let styles = fs.readFileSync(stylesPath, "utf8")
if (!styles.includes("windowSplashScreenBackground")) {
  styles = mustReplace(
    styles,
    '<item name="android:background">@drawable/splash</item>',
    [
      '<item name="android:background">@drawable/splash</item>',
      '        <item name="windowSplashScreenBackground">@color/kairo_background</item>',
      '        <item name="windowSplashScreenAnimatedIcon">@mipmap/ic_launcher_foreground</item>',
      '        <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>',
    ].join("\n"),
    "launch theme"
  )
  fs.writeFileSync(stylesPath, styles)
}

// ── MainActivity: approximate location only ───────────────────────────────────────────────
const javaDir = path.join(mainDir, "java", "com", "timetomatch", "app")
fs.mkdirSync(javaDir, { recursive: true })
fs.writeFileSync(
  path.join(javaDir, "MainActivity.java"),
  `package com.timetomatch.app;

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.webkit.GeolocationPermissions;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

/**
 * Kairo needs the user's location only for distances ("3 km away"), so the app declares and asks
 * for APPROXIMATE location only. Capacitor's default WebView client asks for precise location as
 * well, which would always fail without that permission on Android 11 and older; this client asks
 * for approximate location instead. Everything else (file chooser for photos, dialogs) is
 * Capacitor's default behaviour.
 */
public class MainActivity extends BridgeActivity {

    private GeolocationPermissions.Callback pendingCallback;
    private String pendingOrigin;

    private final ActivityResultLauncher<String> coarseLocation = registerForActivityResult(
        new ActivityResultContracts.RequestPermission(),
        granted -> {
            if (pendingCallback != null) {
                pendingCallback.invoke(pendingOrigin, granted, false);
            }
            pendingCallback = null;
            pendingOrigin = null;
        }
    );

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        bridge.getWebView().setWebChromeClient(new BridgeWebChromeClient(bridge) {
            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.ACCESS_COARSE_LOCATION)
                    == PackageManager.PERMISSION_GRANTED) {
                    callback.invoke(origin, true, false);
                    return;
                }
                if (pendingCallback != null) {
                    pendingCallback.invoke(pendingOrigin, false, false);
                }
                pendingCallback = callback;
                pendingOrigin = origin;
                coarseLocation.launch(Manifest.permission.ACCESS_COARSE_LOCATION);
            }
        });
    }
}
`
)

// ── build.gradle: signing + version ────────────────────────────────────────────────────────
const gradlePath = path.join(appDir, "build.gradle")
let gradle = fs.readFileSync(gradlePath, "utf8")
if (!gradle.includes("signingConfigs")) {
  gradle = mustReplace(
    gradle,
    "android {\n",
    `android {
    signingConfigs {
        // Upload key from GitHub secrets (Google Play). Without it: the repository's debug key,
        // only so that test builds install over each other — such builds are not for Google Play.
        release {
            def keystorePath = System.getenv("ANDROID_KEYSTORE_PATH")
            if (keystorePath) {
                storeFile file(keystorePath)
                storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias System.getenv("ANDROID_KEY_ALIAS")
                keyPassword System.getenv("ANDROID_KEY_PASSWORD")
            } else {
                storeFile file("../../debug.keystore")
                storePassword "android"
                keyAlias "androiddebugkey"
                keyPassword "android"
            }
        }
    }
`,
    "android { block"
  )
  gradle = mustReplace(
    gradle,
    "        release {\n            minifyEnabled false",
    "        release {\n            signingConfig signingConfigs.release\n            debuggable false\n            minifyEnabled false",
    "release build type"
  )
}
const run = process.env.VERSION_CODE || "1"
gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${run}`).replace(/versionName\s+"[^"]*"/, `versionName "1.0.${run}"`)
fs.writeFileSync(gradlePath, gradle)

// ── Launcher icons ─────────────────────────────────────────────────────────────────────────
const src = path.join(root, "resources", "res")
const dst = path.join(mainDir, "res")
function copyDir(from, to) {
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const f = path.join(from, entry.name)
    const t = path.join(to, entry.name)
    if (entry.isDirectory()) {
      fs.mkdirSync(t, { recursive: true })
      copyDir(f, t)
    } else {
      fs.copyFileSync(f, t)
    }
  }
}
copyDir(src, dst)
console.log("configure-android: manifest, security config, signing, icons updated")
