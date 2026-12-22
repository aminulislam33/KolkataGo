# Kolkata Go — Mobile App Guide

Kolkata Go (`v1.2.0`) ships as both an **installable Progressive Web App (PWA)** and a **Capacitor Android project** (`in.kolkatago.app`).

---

## Option 1: Install Instantly as a PWA (Zero Build)

Once your frontend is deployed on Vercel:

- **Android (Chrome):** Open your site, tap **Install App** on the home screen (or menu → **Install app** / **Add to Home screen**).
- **iPhone / iPad (Safari):** Open your site, tap **Share** → **Add to Home Screen**.

It launches full-screen without browser bars, caches static assets offline via `sw.js`, and links straight into the **Planner**, **Bus Routes**, **Metro**, and **Contribute** views via app shortcuts.

---

## Option 2: Build an Android `.apk` for Free (GitHub Actions)

No Java or Android Studio is needed on your computer. The workflow at `.github/workflows/android-apk.yml` builds a debug `.apk` on GitHub's free Ubuntu runners.

1. Commit and push your repo to GitHub.
2. Go to **GitHub → Actions → Build Android APK**.
3. Click **Run workflow**.
4. Enter your Render backend API URL ending in `/api` (for example `https://kolkata-go-api.onrender.com/api`).
5. Wait ~3–5 minutes for the workflow to finish, then open the run and download the **`KolkataGo-Android-APK`** artifact.
6. Unzip it on your phone and install `app-debug.apk` (allow installing from unknown sources if prompted).

> **Tip (automatic builds on releases):** Add a repository variable named `VITE_API_BASE` under **Settings → Secrets and variables → Actions → Variables** (set to your `/api` URL). Every pushed tag matching `v*` (e.g. `v1.2.0`) will then build an APK automatically.

---

## Option 3: Build Locally with Android Studio

If you install [Android Studio](https://developer.android.com/studio) (includes JDK & Android SDK):

```powershell
cd frontend
pnpm cap:sync
pnpm android:open
```

From Android Studio, connect your phone (or launch an emulator) and press **Run**, or use **Build → Build Bundle(s) / APK(s) → Build APK(s)**.

---

## What's Configured

| Item | Location |
| --- | --- |
| PWA manifest & shortcuts | `frontend/public/manifest.webmanifest` |
| Service worker | `frontend/public/sw.js` |
| Install prompt hook | `frontend/src/hooks/usePwaInstall.ts` |
| Capacitor config | `frontend/capacitor.config.ts` (`in.kolkatago.app`) |
| Android project | `frontend/android/` |
| Location & internet permissions | `frontend/android/app/src/main/AndroidManifest.xml` |
| Launcher icons & splash screens | `frontend/android/app/src/main/res/` (26 generated PNGs from `frontend/design/logo-original.png`) |
| Cloud APK workflow | `.github/workflows/android-apk.yml` |
