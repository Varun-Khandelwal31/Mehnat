# Mehnat — Google Play Store Launch & Release Guide

## 1. Release Configuration Included
- **Application ID**: `in.mehnat.workdiary`
- **Target / Compile SDK**: Android 16 (API 36), Min SDK 26 (Android 8.0+)
- **Permissions**: `INTERNET`, `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS` (`android.hardware.microphone` marked `required="false"` so all Android form factors are supported)
- **Backup Policy**: `android:allowBackup="false"` to protect worker-reported local records on shared devices
- **Release Optimization**: `minifyEnabled true` and `shrinkResources true`
- **Native Share Sheet**: Integrated via `@capacitor/share` + `@capacitor/filesystem` for PDF and text statements
- **Privacy Policy Page**: Bundled at `/privacy-policy.html` (also hostable on your production domain for Play Console)

## 2. Generate Your Play App Signing Upload Keystore
Run once (store the `.jks` file and passwords safely outside git):

```bash
keytool -genkey -v -keystore mehnat-release-upload.jks \
  -keyalg RSA -keysize 2048 -validity 10000 -alias mehnat-upload
```

Copy `android/keystore.properties.example` to `android/keystore.properties` and fill in your keystore path and passwords.

## 3. Build Signed Release `.aab` for Google Play Console

```bash
# Point the mobile app to your deployed HTTPS backend (required for live Sarvam voice APIs)
VITE_API_BASE_URL=https://api.your-domain.com npm run cap:sync

cd android
./gradlew bundleRelease
```

The Play Store upload bundle will be generated at:
`android/app/build/outputs/bundle/release/app-release.aab`

## 4. Play Console Listing Copy & Declarations

- **App Name**: मेहनत — Mehnat Work Diary
- **Short Description (EN, <= 80 chars)**: Voice-first Hindi/Hinglish work diary for piece-rate garment workers.
- **Short Description (HI, <= 80 chars)**: सिलाई-कढ़ाई के पीस-रेट काम और बकाया हिसाब की बोलती हिंदी डायरी।
- **Full Description**: Explain clearly that Mehnat helps home-based piece-rate garment workers record quantities, rates, received payments, promises, and corrections in Hindi/Hinglish, and export worker-reported PDF/text statements. Explicitly state records are worker-reported and stored locally on the device (not independently verified or legally certified proof of payment).
- **Privacy Policy URL**: `https://your-domain.com/privacy-policy.html`
- **Data Safety Form**:
  - Data collected transiently for voice feature: **Audio files** (sent to configured speech provider when user taps Record; not stored/logged on server by default; encrypted in transit over HTTPS).
  - Local diary records stay on-device in IndexedDB; user can export JSON or delete all data in-app.
- **App Content / Target Audience**: Adults (18+ home-based workers).
- **Permissions Declaration (`RECORD_AUDIO`)**: Requested only when user taps Record to dictate piece-rate work entries, corrections, or balance questions.
