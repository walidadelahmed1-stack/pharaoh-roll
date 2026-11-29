# Pharaoh Roll (الكرة الفرعونية)

Original 3D rolling-ball game with a Pharaonic theme, 20 levels. Plain WebGL, no game engine.

- Web version: https://walidadelahmed1-stack.github.io/pharaoh-roll/ (served from `docs/`)
- Android APK: built by GitHub Actions (`.github/workflows/build-android.yml`), published under Releases (tag `apk-latest`).

## Build
    npm install --legacy-peer-deps
    npm run build        # bundles src/ into docs/

## Accounts and ads
- Google sign-in and cloud save use Firebase project `untangling-the-threads` (Firestore collection `pharaohRoll/{uid}`).
- Ads (AdMob) run only inside the Android app, never on the web page. Currently Google demo ads. See `admob.json` and `src/ads-config.js` to switch to real ad units.
- Native Google sign-in needs `google-services.json` in the repo root (Firebase Android app `com.walidadel.pharaohroll` with the SHA-1 of `pharaoh-sideload.keystore`).
- Release builds are signed with a private keystore stored in the Actions secrets `ANDROID_KEYSTORE_B64` and `ANDROID_KEYSTORE_PASSWORD` (alias `pharaoh-release`). Without them the build falls back to the old `pharaoh-sideload.keystore`.
- The in-game store (skins, trails) uses coins earned by playing, with an optional rewarded ad. No real-money purchases.
