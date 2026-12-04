# MOVIE PORTAL / Movie Hub (`MOVIEHub`)

A full-featured movie, series, and anime streaming web app, Progressive Web App (PWA), and Android Capacitor client built with React 19, Vite 6, Tailwind CSS v4, Firebase Authentication & Firestore, and an Express streaming backend.

---

## A. Project Overview

**MOVIEHub** (`MOVIE PORTAL / Movie Hub`) delivers a Netflix-style browsing and playback experience across desktop browsers, mobile PWAs, and Android devices. The static React frontend deploys cleanly on **Cloudflare Pages** (Free Plan), while optional Telegram MTProto streaming, FFmpeg HLS transcoding, metadata enrichment, and Web Push broadcasting are served by the companion Express backend (`server.ts`) referenced via `VITE_API_BASE_URL`.

---

## B. Key Features

- **Curated Catalog & Real-Time Updates**: Browse Bollywood, Hollywood, South Hindi Dubbed, Punjabi, Web Series, and Anime catalogs hydrated from IndexedDB cache, static seed JSON, and live Firestore `onSnapshot` listeners.
- **Adaptive Video Player (`hls.js`)**: Multi-quality stream switching (`1080p`, `720p`, `480p`, `360p`), HLS live/VOD playback, subtitle track support (`.vtt`), audio language metadata, and resume-from-last-position playback.
- **Personalization & User Library**: Cross-device Firebase sync for **Continue Watching**, **My List**, **Likes**, **Ratings**, **Reviews**, and **Family Mode** content filtering (`users/{uid}/*`).
- **Debounced Search & Genre Filtering**: Instant 200ms debounced search across titles, original titles, genres, and languages, multi-select genre chips, and persisted recent searches.
- **PWA & Offline Support**: Installable Progressive Web App via `vite-plugin-pwa`, Apple iOS Home Screen profile download (`/api/ios-profile`), offline playback management (`/downloads`), and Web Push release notifications.
- **Admin Dashboard (`/admin`)**: Protected movie/series editor, IMDb/OMDb/Wikipedia metadata lookup, remote APK OTA version controls, Web Push release broadcaster, and Telegram channel sync/auto-publish tooling.
- **Android Native Shell (Capacitor 6)**: Native status bar, splash screen, hardware back navigation, APK download bridge, and native Google Sign-In bridge.

---

## C. Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, TypeScript, Vite 6, Tailwind CSS v4, React Router v7, `motion`, `lucide-react` |
| **Media & Streaming** | `hls.js`, HTML5 Video, Express `server.ts`, `fluent-ffmpeg` (optional server-side transcoding) |
| **Database & Auth** | Firebase Authentication (Google + Email/Password), Cloud Firestore, `firebase-admin` |
| **PWA & Mobile** | `vite-plugin-pwa`, Web Push (`web-push`), Capacitor 6 (`@capacitor/android`) |
| **Integrations** | Telegram MTProto (`telegram` / GramJS), OMDb API, IMDb suggestions, Wikipedia metadata |

---

## D. Deployment Guide for Cloudflare Workers & Pages (Free Tier)

Cloudflare hosts the static SPA (`dist/`) for free via either **Cloudflare Workers Static Assets** (`npx wrangler deploy` — default for new Cloudflare Git imports) or **Classic Cloudflare Pages** with automatic GitHub CI/CD previews and custom domain SSL.

### 1. Connect GitHub Repository to Cloudflare
1. Push your repository to GitHub.
2. Sign in to the [Cloudflare Dashboard](https://dash.cloudflare.com/) and navigate to **Workers & Pages** > **Create** > **Import a repository**.
3. Authorize GitHub and select your `MOVIEHub` repository (`Sivobob/-Movie-Portal-Hub` or your fork).

### 2. Configure Build & Deploy Settings
Use these exact settings in Cloudflare:

| Setting | Workers Static Assets (Default) | Classic Cloudflare Pages |
| --- | --- | --- |
| **Production branch** | `main` | `main` |
| **Build command** | `bun run build:pages` *(or `npm run build:pages`)* | `npm run build:pages` *(or `bun run build:pages`)* |
| **Deploy command** | `npx wrangler deploy` | *(Handled automatically by Pages)* |
| **Build output directory** | `./dist` *(configured in `wrangler.jsonc`)* | `dist` |
| **Root directory** | `/` *(leave blank)* | `/` *(leave blank)* |

> **Why `build:pages` + `wrangler.jsonc`?**
> - `build:pages` runs `vite build` cleanly without compiling `dist/server.js` into `dist/`.
> - `public/.assetsignore` also excludes `server.js` so backend code is never uploaded as a public asset even if `bun run build` is used.
> - `wrangler.jsonc` pre-configures `"directory": "./dist"` and `"not_found_handling": "single-page-application"`, preventing Wrangler from auto-installing `@cloudflare/vite-plugin` or running a duplicate build during `npx wrangler deploy`.

### 3. Build Environment Variables (Cloudflare)
In Cloudflare **Settings > Variables and Secrets** (or **Build > Variables**), add:

- `NODE_VERSION` = `20` *(optional; Cloudflare already provides Node 24 + Bun 1.4)*
- `VITE_API_BASE_URL` = `https://your-backend-host.example.com` *(URL of your hosted Express `server.ts` instance on Cloud Run, Render, Railway, or Fly.io — omit trailing slash)*
- `VITE_OMDB_API_KEY` = *(optional)* your OMDb API key for client-side metadata lookups

### 4. Included Cloudflare Routing & Security Files
All files in `public/` are automatically copied into `dist/` during `vite build`:
- **`wrangler.jsonc`**: Configures Cloudflare Workers Static Assets (`directory: "./dist"`, `not_found_handling: "single-page-application"`) for direct SPA route refreshes on `/search`, `/my-list`, `/downloads`, `/settings`, `/me`, `/login`, and `/admin`. Classic Cloudflare Pages also falls back to `/index.html` automatically when no `404.html` exists.
- **`public/.assetsignore`**: Ensures `server.js` is excluded from static asset uploads.
- **`public/_headers`**:
  - Sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy`.
  - Sets `Cross-Origin-Opener-Policy: same-origin-allow-popups` on `/*` so Firebase Google Sign-In popups work cleanly.
  - Disables aggressive caching on `/index.html`, `/sw.js`, `/sw-push.js`, `/version.json`, and `/manifest.*` (`Cache-Control: no-store, no-cache, must-revalidate`) while caching immutable `/assets/*` and `/posters/*` for 1 year.

### 5. Cloudflare Free Tier File Size Check
Cloudflare Pages enforces a **25 MiB per-file limit**. All assets in `public/` and `dist/` are well below 25 MiB (the largest static asset, `movies-seed.json`, is ~3.8 MB).

### 6. Custom Domain Setup
1. In Cloudflare Pages, open **Custom domains** > **Set up a custom domain**.
2. Enter your domain or subdomain (e.g., `movies.yourdomain.com`) and follow the CNAME DNS prompt (automatic if DNS is managed on Cloudflare).
3. Add both your `*.pages.dev` domain and custom domain to **Firebase Console > Authentication > Settings > Authorized domains** (see Section F).
4. Add your `*.pages.dev` and custom domain origins to `CORS_ALLOWED_ORIGINS` on your remote Express backend (`server.ts`).

---

## E. Environment Variables

Never commit `.env` or secret tokens to Git. Define frontend build variables in Cloudflare Pages and backend secrets on your Node host (Cloud Run, Render, etc.).

### Frontend Build Variables (`VITE_*` — Safe for Cloudflare Pages)
| Variable | Required | Description |
| --- | --- | --- |
| `VITE_API_BASE_URL` | Yes (for streaming/admin backend) | Public HTTPS origin of your Express `server.ts` backend (e.g., `https://api.yourdomain.com`). |
| `VITE_OMDB_API_KEY` | Optional | OMDb API key for client-side metadata matching fallback. |

### Backend Server Variables (`server.ts` — Remote Node Host Only)
| Variable | Required | Description |
| --- | --- | --- |
| `ADMIN_PASSCODE` | Optional | Server-verified passcode for `POST /api/admin/unlock`. Leave empty to require Firebase Admin Google/Email login only. |
| `ADMIN_SESSION_SECRET` | Recommended if `ADMIN_PASSCODE` set | Secret used to HMAC-sign short-lived admin session tokens. |
| `CORS_ALLOWED_ORIGINS` | Recommended | Comma-separated allowed origins for mutating API routes (e.g., `https://moviehub.pages.dev,https://movies.yourdomain.com`). `*.pages.dev`, `localhost`, and `capacitor://localhost` are also supported. |
| `FIREBASE_PROJECT_ID` | Optional | Firebase project ID override for `firebase-admin`. |
| `FIREBASE_API_KEY` | Optional | Firebase API key override if needed by backend scripts. |
| `TELEGRAM_API_ID` | Required for Telegram features | Telegram MTProto API ID from `my.telegram.org`. |
| `TELEGRAM_API_HASH` | Required for Telegram features | Telegram MTProto API Hash from `my.telegram.org`. |
| `TELEGRAM_BOT_TOKEN` | Required for Telegram bot sync/streaming | Bot token from `@BotFather`. |
| `TELEGRAM_SESSION_STRING` | Optional | Pre-generated GramJS `StringSession` to avoid bot re-login on cold starts. |
| `TELEGRAM_PRIVATE_CHANNEL` | Optional | Target channel ID or invite link for auto-sync. |
| `TELEGRAM_WEBHOOK_SECRET` | Recommended | Shared secret verified against `x-telegram-bot-api-secret-token` on `POST /api/telegram/webhook`. |
| `OMDB_API_KEY` | Optional | OMDb API key for server-side movie/series metadata enrichment. |
| `GEMINI_API_KEY` | Optional | Google Gemini API key for server-side metadata routes. |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | Optional | Explicit Web Push VAPID keypair (otherwise deterministically derived from `VAPID_KEY_SEED`). |
| `VAPID_KEY_SEED` | Optional | Custom seed string when deriving deterministic VAPID keys. |
| `MAX_CONCURRENT_FFMPEG` | Optional | Maximum concurrent FFmpeg HLS transcoding jobs. |
| `GITHUB_TOKEN` | Optional | GitHub token if querying private release stats. |

---

## F. Firebase Setup & Database Rules

1. **Project Configuration**: Ensure `firebase-applet-config.json` contains your Firebase Web App config (`projectId`, `appId`, `apiKey`, `authDomain`, `storageBucket`, `messagingSenderId`, and optional `firestoreDatabaseId`).
2. **Authentication Providers**: In **Firebase Console > Authentication > Sign-in method**, enable:
   - **Google**
   - **Email/Password**
3. **Authorized Domains (Critical for Cloudflare Pages)**:
   In **Firebase Console > Authentication > Settings > Authorized domains**, add:
   - Your Cloudflare Pages preview/production domain (e.g., `your-project.pages.dev`)
   - Your custom domain (e.g., `movies.yourdomain.com`)
   - `localhost` (for local testing)
4. **Firestore Rules (`firestore.rules`)**:
   - `movies`, `announcements`, `app_config`: Public read (`get, list`), admin-only write (`isAdmin()`).
   - `admins/{uid}`: Admin-only read/write.
   - `users/{userId}` and subcollections (`watched_movies`, `watch_history`, `my_list`, `ratings`, `likes`, `user_watched`, `preferences`): Strict owner-only read/write (`request.auth.uid == userId`).
   - `users/{userId}/reviews/{movieId}`: Public read, owner-validated create/update.
   - Catch-all rule denies any unmatched path (`allow read, write: if false;`).
   Deploy rules with `firebase deploy --only firestore:rules`.
5. **Admin Accounts**:
   Grant admin access using Firebase Custom Claims (`admin: true` via `scripts/set-admin.js`), adding a document under `admins/{uid}`, or signing in with a verified email listed in `firestore.rules` & `src/server/authMiddleware.ts`.

---

## G. Local Development

```bash
# 1. Install dependencies
npm install

# 2. Create your local environment file
cp .env.example .env
# Fill in backend credentials (Telegram, OMDb, ADMIN_PASSCODE, etc.) in .env

# 3. Start full-stack dev server (Express + Vite middleware on port 3000)
npm run dev

# 4. Type-check TypeScript
npm run lint

# 5. Build static Cloudflare Pages output into dist/
npm run build:pages

# 6. Build full-stack production bundle (SPA + dist/server.js)
npm run build
```

---

## H. Troubleshooting

| Issue | Cause & Fix |
| --- | --- |
| **404 on page refresh (e.g. `/search`, `/admin`)** | Ensure `wrangler.jsonc` has `"not_found_handling": "single-page-application"` (do not add `/* /index.html 200` in `_redirects`, which causes Cloudflare Workers error `100324`). |
| **`auth/unauthorized-domain` on Google/Email Sign-In** | Add your `*.pages.dev` and custom domain under **Firebase Console > Authentication > Settings > Authorized domains**. |
| **Google Sign-In popup blocked or closes without session** | Confirm `public/_headers` includes `Cross-Origin-Opener-Policy: same-origin-allow-popups`. Ensure third-party cookies/popups are not blocked. |
| **CORS errors calling remote Express backend** | Verify `VITE_API_BASE_URL` has no trailing slash and matches your backend HTTPS URL, and add your Cloudflare Pages origin to `CORS_ALLOWED_ORIGINS` on the backend. |
| **Admin unlock returns 503 or 401** | If using passcode unlock, set `ADMIN_PASSCODE` and `ADMIN_SESSION_SECRET` on your backend server, or sign in with an authorized Firebase Admin Google/Email account. |
| **Stale UI after deploying a new Cloudflare Pages build** | `public/_headers` forces `no-cache` on HTML and `sw.js`. If testing an older cached browser tab, unregister the Service Worker in DevTools (`Application > Service Workers`) and hard reload. |

---

## I. Project Structure

```text
├── public/
│   ├── .assetsignore         # Excludes server.js from Cloudflare asset uploads
│   ├── _headers              # Cloudflare security & cache headers
│   ├── manifest.webmanifest  # PWA manifest
│   ├── movies-seed.json      # Static catalog seed (~3.8 MB)
│   ├── posters/              # Local poster images
│   ├── sw-push.js            # Web Push notification service worker handler
│   └── version.json          # App version & OTA metadata
├── src/
│   ├── components/           # Pages & UI (HomePage, VideoPlayerModal, SearchPage, AdminDashboard, SettingsPage, etc.)
│   ├── context/              # AuthContext, MoviesContext
│   ├── server/               # Express routers & auth middleware (authMiddleware, telegramRouter, pushRouter, videoRouter, etc.)
│   ├── services/             # Firestore, user history/list/preferences, Web Push, OTA update services
│   ├── utils/                # apiConfig, adminSession, browserTelegramStream, platform, poster/duration helpers
│   ├── App.tsx               # Lazy-loaded routes & AdminRoute guard
│   └── firebase.ts           # Firebase SDK initialization & offline persistence
├── android/                  # Capacitor Android project
├── firestore.rules           # Firestore security rules
├── server.ts                 # Express API server & production/dev entry point
├── vite.config.ts            # Vite + Tailwind v4 + PWA + vendor chunk splitting
└── package.json              # Scripts (dev, build, build:pages, start, lint)
```

---

## J. Credits & License

Maintained as **MOVIEHub** (`MOVIE PORTAL / Movie Hub`). Built for open deployment across Cloudflare Pages, Firebase, and Android Capacitor.
