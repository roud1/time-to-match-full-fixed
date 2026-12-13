# Time to Match

A cinematic dating app built with **Next.js 16** (App Router), optional **PostgreSQL**, and real-time match/chat mechanics. Matches expire in 24 hours — use them or lose them.

## Modes

| Mode | When | Behavior |
|------|------|----------|
| **Demo** | `DATABASE_URL` empty | localStorage-only auth, discover deck, and chat — no server persistence |
| **Production** | `DATABASE_URL` + `AUTH_SECRET` set | Real auth, likes/matches, chat, cron jobs, notifications |

Check mode anytime: `GET /api/ready` → `{ mode: "demo" \| "production", database, auth }`.

## Project structure

Modular monolith — Next.js App Router at the root, with clear boundaries:

| Path | Role |
|------|------|
| `app/` | Next.js routes & layouts (thin `app/api/**/route.ts` wrappers) |
| `client/` | Frontend: components, hooks, styles, client `lib/` |
| `server/` | Backend domain: auth, match-engine, repositories, billing, realtime |
| `api/handlers/` | API route handler logic (imported by `app/api`) |
| `database/` | SQL migrations (`database/migrations/`) |
| `config/` | Env schema (`config/env.ts`), app/stripe/database constants |
| `shared/` | Types shared across client and server |

TypeScript path aliases: `@/client/*`, `@/server/*`, `@/api/*`, `@/database/*`, `@/config/*`, `@/shared/*`.

## Quick start

### Demo (no database)

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Production locally

```bash
npm install
npm run db:setup    # Docker Postgres + .env.local + migrations
npm run dev
curl http://localhost:3000/api/ready
```

Or manually: `docker compose up -d`, copy `.env.example` → `.env.local`, set `DATABASE_URL` and `AUTH_SECRET`, then `npm run db:migrate`.

## Scripts

| Script | Description |
|--------|-------------|
| `npm run dev` | Start dev server |
| `npm run build` | Production build |
| `npm run start` | Start production server |
| `npm run lint` | ESLint |
| `npm run format` | Prettier write |
| `npm run typecheck` | TypeScript (`tsc --noEmit`) |
| `npm run test:e2e` | Playwright smoke tests |
| `npm run db:migrate` | Apply SQL migrations |
| `npm run db:setup` | Docker Postgres + migrate + `.env.local` |
| `npm run db:cleanup` | Delete expired profiles/messages |
| `npm run check:env` | Validate env vars |
| `npm run check:env:strict` | Fail on missing required production vars |
| `node scripts/smoke-test.mjs` | Post-deploy smoke test (register, discover, APIs) |

## Environment variables

Copy `.env.example` to `.env.local`. Required for production:

- `DATABASE_URL` — PostgreSQL connection string
- `AUTH_SECRET` — session JWT secret (≥32 chars)
- `NEXT_PUBLIC_APP_URL` — canonical public URL
- `CRON_SECRET` — protects `/api/v1/cron/*` routes
- `ADMIN_API_KEY` — protects admin APIs and the `/admin` reports UI (≥8 chars; sent as `x-admin-key` header)

Optional integrations (see `.env.example` for full list):

- **Sentry** — `SENTRY_DSN` for error tracking (no-op if unset)
- **Upstash Redis** — `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` for shared rate limits
- **Resend** — `RESEND_API_KEY` for expiry emails and password reset
- **Web Push** — works without setup: the server creates its VAPID key pair once and keeps it in `app_settings`; `VAPID_*` variables override it

## Deployment

See **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)** for Vercel, Render, Railway, and Docker deploy steps.

### Production env checklist

Run **`npm run check:env:strict`** with production env (`NODE_ENV=production` or hosted flags) before every deploy. It fails on missing required vars and warns on weak secrets.

| Variable | Required | Notes |
|----------|----------|-------|
| `DATABASE_URL` | **Yes** | PostgreSQL connection string (pooled URL on serverless). Without it the app runs in **demo mode**. |
| `AUTH_SECRET` | **Yes** | Session JWT secret — `openssl rand -base64 32`, ≥32 chars when `DATABASE_URL` is set. |
| `NEXT_PUBLIC_APP_URL` | **Yes** (hosted) | Canonical `https://your-domain` for OG, sitemap, PWA, and Stripe redirects. |
| `CRON_SECRET` | **Yes** (hosted) | Protects `/api/v1/cron/*`; Vercel Cron sends `Authorization: Bearer …`. |
| `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` | **Yes** (Vercel prod) | Shared rate limits and realtime state across instances. |
| `ADMIN_API_KEY` | Recommended | Protects `/admin` and admin APIs (`x-admin-key` header). |
| `SENTRY_DSN` | Optional | Error tracking via `@sentry/nextjs` (no-op if unset). |
| `RESEND_API_KEY` + `RESEND_FROM_EMAIL` | Optional | Match-expiry email and password reset. |
| `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME` | Optional | Emails (password reset, email confirmation) over Brevo's HTTPS API — **use this on Render's free plan**, which blocks outgoing SMTP ports 25/465/587. Free: 300 emails/day; the sender address must be verified in Brevo. Takes priority over SMTP and Resend. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Optional | Same emails over SMTP (wins over Resend). Not on Render's free plan (SMTP ports blocked). |
| `VAPID_*` / `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | Optional | Web Push keys; optional — without them the server creates and stores its own pair (`server/push/web-push.ts`). |
| `S3_*` | Optional | Presigned photo uploads (R2/S3); base64 fallback in demo. |
| `STRIPE_*` | Optional | Premium/VIP billing when keys are set. |
| `OPENROUTER_API_KEY` | Optional | Turns on AI (see "AI analysis"). Without it every AI feature uses its built-in logic. |

**Deploy steps:**

1. Copy `.env.example` → set required vars on your host (Production + Preview as needed).
2. `NODE_ENV=production npm run check:env:strict` — fix all errors before shipping.
3. `npm run db:migrate` against production Postgres (safe to re-run; tracks applied files).
4. `npm run build` (CI also runs lint, typecheck, Playwright `@db` tests when Postgres is available).
5. Verify `curl https://your-domain/api/ready` → `mode: "production"`, `database: "ok"`, `auth: "ok"`.
6. `BASE_URL=https://your-domain node scripts/smoke-test.mjs` — register, discover, core APIs.

Cron routes (protected by `CRON_SECRET`):

- `POST /api/v1/cron/expire-matches` — every minute
- `POST /api/v1/cron/notify` — every 15 minutes (email + push expiry alerts)
- `POST /api/v1/cron/cleanup` — weekly DB cleanup (expired conversation messages; accounts are never deleted here)

## Home animation (Kairo)

The start screen shows a particle animation instead of a photo (`client/components/home/particle-scene.tsx`): pale-violet particles drift across the whole start screen and slowly gather into two profiles along soft curves. The profiles glide together in one unbroken movement, their lips come level (in the source picture his are higher), both lift their chins and they kiss on the lips: the lips light up with a heartbeat glow and the heads sway together. Then the particles re-form into the Kairo heart-hourglass and scatter again.

- The 24-hour timer card is an illustration: it counts down from 24:00:00 once a second while the page is open (nothing is stored or sent).
- Inside the app (Android shell or installed PWA) a signed-in user sees the start screen as a ~9 s intro (up to the kiss), then it fades into the feed; the "Feed" button skips the wait. On the website the start screen stays as it is.
- Full-screen Canvas 2D behind the content, ~14.5 s loop, 6000 particles; pauses when the tab is hidden or the canvas is off-screen; draws every 2nd/3rd particle if a device cannot keep up; `prefers-reduced-motion` shows one still frame (the mark).
- The point clouds are generated by `node scripts/build-home-particles.mjs` from `design/home-animation-reference.gif` (faces) and `public/kairo/kairo-logo.webp` (mark) into `client/components/home/particles-data.ts` (3 bytes per point). The scene and its data load as a separate chunk after the page is shown.

## Auth screens (Kairo)

Sign-in (`/login`), password recovery and reset, and the sign-up wizard (`/register`, all four steps) use the start page's look: Kairo logo, deep violet-black background with faint stars, pale-violet accent `#C9B8FF`, pale-violet main button with dark text (`client/components/auth/kairo-auth.css`, scoped to screens holding `.ttm-app-login`). Forms, steps, validation and API calls are unchanged.

## Redesign "A + B" (time is the hero, photo-first feed)

`client/components/app/kairo-redesign.css` (loaded last) plus small markup changes; logo, violet-black palette, pale-violet accent and Manrope unchanged.
- **Teal sand** (`--kr-sand`, from the logo) marks only time: a ring of remaining time around every chat avatar and a strip of live matches (least time first) on the Chats screen (`TimeRing`, `client/lib/match-time-left.ts`); under 4 hours it turns warm (`--kr-late`), frozen matches are violet.
- **Chat header:** "Time to get to know each other" with a live clock, a draining sand bar and what keeps it going ("5 more messages — and +6 hours", frozen, extended) — `chat-sand-timer.tsx` (app only; the website keeps the bond meter).
- **Feed card (B):** photo across the full width, large light name, "age, city, distance", the bio as a quote, "In common: …", a hint that a mutual like opens 24 hours, actions floating over the photo with a wide "Like" button.
- **Match screen:** an hourglass of the two photos with the Kairo mark as its waist (turns once), a large 24:00:00 clock, then the conversation starters.
- **Other screens:** Profile (photo-first header, completeness bar, "Live matches" with time rings), Blind Date intro (large title, the date's minutes as a sand clock, rules as plain rows), Map (map across the width, the chosen person as a photo card), Likes (photo tiles, 24-hour hint), Settings (text tabs, plain lists), sign-in / sign-up (large title, fields as lines).
- Profile and the welcome screen load the account from the server on a new device instead of sending a signed-in person to sign-up (test `profile-fresh-device`).

## App shell & feed (Kairo)

The dark theme of every app screen (feed, likes, map, chats, profile, sign-in/up) uses the Kairo tokens set in `app/typography.css`: `--lv-pink`/`--lv-purple` = `#C9B8FF`, `--lv-gradient` = flat pale violet, `--lv-on-accent` = `#1B1430` (text/icons on accent fills), violet-black surfaces; no ambient glows. The light theme uses the same Kairo look on paper (see Appearance below). The signed-in app (header, feed, bottom dock — shared by every tab) uses the Kairo palette: Kairo logo, violet-black `#0E0B14`, pale-violet accent `#C9B8FF` for the like button (dark heart), super-like outline, active tab, filters and unread counters (`client/components/app/kairo-app.css`). In an iPhone home-screen app the reported viewport is one status bar shorter than the screen and iOS leaves the bottom strip undrawn; `app/layout.tsx` sets `--kr-ios-gap` (that difference), and the dock and the start page then leave out the home-indicator inset (it already lies outside the page), so nothing ends up under that strip and there is no extra empty band. The feed is minimal like the start page: header with logo, likes and notifications only (Premium is in Profile), one filter button over the card, full-height photo with a thin name, outline pass / pale-violet like / outline super-like, rewind as a quiet side icon.

## Daily picks (the feed)

The app's feed (**Знайомства**) opens on **today's picks** instead of an endless deck: up to **10 people a day**, a new set at **19:00 in the viewer's time zone** (`client/components/app/daily-picks.tsx`, `server/daily-picks/*`, table `daily_picks`, migration `037`).

- **Who is picked.** The usual feed rules (gender / age / distance / search filters, photo, blocks, admin-only test profiles) via `buildCandidateProfiles`, ordered by compatibility. People who already liked the viewer come a little earlier. The answers to "Not now" from the last two weeks adjust the order: "too far" prefers closer people, "another goal" the same goal, "too little about them" filled-in profiles. The set is stored, so it stays the same all day; if fewer than 10 fit, the set is topped up on the next visit when someone new appears.
- **Why.** Each pick stores facts (shared interests, the same goal, distance ≤ 15 km), shown as lines under *Why Kairo picked them*. **Kairo AI** writes one sentence per person in the viewer's language, in one request per set (`daily_picks` in `ai_usage`, the per-user daily limit applies). Only catalogue interests, the goal and a rounded distance are sent: no names, photos, "about me", answers or messages. Without AI (or over the limit) the first fact is shown instead.
- **Meet** = an ordinary like with *what caught your eye* (`/api/discover/like`); mutual → the usual 24-hour match. **Not now** asks *What's off?* (optional: not my type, too far, another goal, too little about them, just not now) and keeps that person out of the picks for 14 days (60 for "not my type" / "another goal"). The other person never sees it.
- When everyone is decided: a countdown to the next set and the day's results (waiting for a reply / mutual → open chat / not now).
- **All profiles** opens the previous one-card-at-a-time feed (kept unchanged, with *Today's picks* to go back); the choice lasts for the session.
- API: `GET /api/discover/daily?tz=<IANA>&locale=<uk…>[&filters, lat, lng]`, `POST /api/discover/daily/not-now {targetUserId, reason?, tz?}` (only people in today's set). Tests: `tests/e2e/daily-picks.spec.ts`.

## Feed: story card and "what caught your eye"

Instead of judging a person by one photo, the app feed card (`client/components/app/app-feed-card.tsx`) is a short **story**: cover photo → *About* (bio and dating goal) → interests (*What you share* first, with the 2nd photo) → the *little touch* answer (`profile.promptFavorite`, with the 3rd photo) → remaining photos (max 6 chapters). Bars at the top show the chapter; tap the right/left half of the card to move. Chapters without data are skipped, so a profile with photos only works like the old photo card. Below the card the hint reads "Tap the card to see more" until the last chapter. Pass and like stay available on every chapter.

**Like asks what caught the eye** (`client/components/app/like-reason-sheet.tsx`): the like button, a swipe to the right and the like in the full profile open a sheet with the choices for that profile — each shared interest ("Me too: coffee"), the photo on screen ("Photo 2"), *About*, the little touch — plus an optional note (≤140 characters, no links, e-mails, phone numbers or messenger handles: `client/lib/contact-details.ts`, the same rule as blind dates, checked in the app and on the server). *Just like, no reason* sends a plain like; super like is unchanged.

The reason is stored on the like (`likes.reason` JSONB, migration `036_like_reasons.sql`); the server keeps an interest only if it is one of the liked person's (`server/matching/like-reason.ts`). It shows up in **Who liked you** (with Premium: under the name, with the note; without: the reason alone on the blurred card, never the note) and, after a match, at the top of the chat as **How it started** — both people's reasons (`client/components/chat/like-reasons-pin.tsx`). The match itself and its 24-hour timer are unchanged. Tests: `tests/e2e/like-reasons.spec.ts`.

## Shared test profiles

`scripts/db-seed-demo.mjs` (runs on deploy when `SEED_DEMO_PROFILES=1`) keeps 20 shared test profiles (`demo*@demo.timetomatch.local`, cannot sign in) **visible to admins only** (`profile.demo`). Each has a bio, interests, a dating goal and a little-touch answer, so every story chapter can be checked. The first 4 like every real account with a reason and a short note (likes screen, first lines of a chat). Six more profiles (Ukrainian cities) are defined and are created only once their own AI-generated portraits `demo-21` … `demo-26` are added to `public/demo/people` — a test profile never borrows another one's face.

## Admin test profile

To check the feed on the live site, an admin opens `/admin` (in the app: Settings → *Admin panel*, a row shown to admins only) → **Test profile** → *Create test profile*. One profile per admin is created near the admin (opposite gender, AI-generated portrait from `public/demo/people`), flagged as a test profile (badge on the card) and **visible to admins only** — Discover hides `profile.adminOnly` profiles from everyone else (`server/repositories/admin-test-profile.ts`, `POST`/`DELETE /api/admin/test-profile`). *Delete* removes it. It cannot sign in.

Test profiles (shared and the admin's own) skip the admin's age range and search radius, so they always reach the feed and today's picks (gender still applies; they never reach regular users). Pressing *Create test profile* again also rebuilds the admin's daily picks, forgets "not now" on test profiles, clears the admin's own skips and pending likes on the shared test profiles, so they all come back to the admin's feed, and reports how many shared profiles of the gender the admin looks for are on the server (none at all means the deploy seed did not run: set `SEED_DEMO_PROFILES=1`; none of that gender: check *Looking for* in the profile).

## Dating goal in the feed

The dating goal in a profile does not filter the feed: people with another goal or none set are shown. Only a goal chosen in the search filters (`/api/discover?purpose=…`) narrows the feed to that goal (`api/handlers/discover/handler.ts`).

## Brand name

The product is called **Kairo** everywhere users see it: all 9 locales, page titles and metadata, the web-app manifest and icons (generated from the Kairo mark: `public/icons/*`, `public/icon.svg`, `public/kairo/kairo-mark.webp`, `kairo-wordmark.webp`), the `Logo` component, push and e-mail copy, the AI helper ("Kairo AI") and the Capacitor app name. Code identifiers, CSS class prefixes (`lv-`, `ttm-`) and storage keys keep their old names so saved data and sessions are unaffected.

## Typography (Kairo)

One system for every screen, in [`app/typography.css`](app/typography.css):

- **Manrope Variable** (SIL OFL), self-hosted in `public/fonts/manrope`, split by script with `unicode-range` (latin, latin-ext, cyrillic, cyrillic-ext, greek, vietnamese); latin + cyrillic are preloaded in `app/layout.tsx`. Missing glyphs fall back to the platform UI font.
- The `@font-face` offers only weights **200–500** and `font-synthesis: none` is set, so no screen can render Bold/ExtraBold/Black (old `font-weight: 700` rules show as 500). No italics in the interface.
- Tokens: `--kr-font`, weights `--kr-w-*`, sizes `--kr-fs-display` (200, 32–36), `--kr-fs-title` (300, 26–28), `--kr-fs-subtitle` (300, 20–22), `--kr-fs-name` (24–28), `--kr-fs-body` (300, 15–16, line-height 1.5), `--kr-fs-chat` (16), `--kr-fs-timer` (200, 36–48), `--kr-fs-button` (400, 16), `--kr-fs-input` (300, 16), `--kr-fs-nav` (400, 11–12), `--kr-fs-small` (400, 12–14); letter-spacing 0.01–0.02em.
- Colours (dark theme): text `#F5F5F5`, secondary `#A6AAA8`, accent `#19E6A0`, background `#090B0A`. The start screen uses a pale-violet palette: accent `#C9B8FF`, background `#0E0B14`, text `#F5F3FA`, secondary `#ABA5BA` (`client/components/home/kairo-home.module.css`).
- All older font tokens (`--font-sans`, `--lv-font`, `--dt-font-*`, …) point to the same family; the handwritten "Kairo" exists only in the logo image.

## Appearance (light / dark)

Settings → Appearance: light, dark (default) or system. Stored per device (`localStorage["lv-theme"]`) and applied before the first paint as `html[data-lv-theme]` (`client/lib/lv-theme.ts`).
- `client/components/app-mode/luvia-light.css` — light tokens (`--lv-*`, legacy `--ink` / `--void` / `--surface-*`) and hand-written fixes. Tailwind `text-white` / `bg-white/x` / `border-white/x` follow `--color-white`, which the light theme points at the ink colour.
- Light theme in Kairo colours: the accent is a deeper violet `#6A4CD4` (white text on it; the dark theme's `#C9B8FF` is too faint on white), the teal "time left" is `#0D8A73` and the late orange `#B4531C`, both darkened for contrast. The Kairo shell (`kairo-app.css`) sets its violet-black tokens only for the dark theme, so every tab, the open chat (room, timer, messages, field), the map and the dock follow the light setting. Labels over photos (profile hero) keep the light-on-dark accents in both themes. Test: `tests/e2e/theme-chat.spec.ts`.
- `client/components/app-mode/luvia-light-generated.css` — generated by `node scripts/gen-light-theme.mjs` from screen styles that use literal dark colours. Re-run it after changing those styles.

## Notifications

**Instant** (sent the moment it happens, no cron involved):
- someone liked you (no name — who liked you is a Premium feature), new match (both people), new chat message (no message text; at most one push per conversation every 3 minutes — `push_throttle`).
- Texts in the 9 app languages (`server/push/push-copy.ts`), language taken from the device / browser that registered.
- Channels (`server/push/notify.ts`):
  1. **Web Push** — browsers and the iPhone home-screen app (iOS 16.4+). Keys: `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` if set, otherwise a pair the server creates once and keeps in `app_settings` (migration 033; never rotate it — subscriptions are bound to the public key). Subscriptions the push service reports as gone (404/410) are dropped. Users turn it on from the card on the Chats screen or in Settings → Notifications.
  2. **Android app (Firebase Cloud Messaging)** — requires `FIREBASE_SERVICE_ACCOUNT` on the server (service-account JSON, raw or base64) and the `GOOGLE_SERVICES_JSON` repository secret for the APK build. The app asks for permission once after sign-in; tokens are stored in `push_devices` (`POST/DELETE /api/push/device`). Without the secret the APK is built without notifications. Firebase tokens are dropped only when Firebase says the token is dead (not on payload / server errors). `GET /api/push/config` reports `nativePush: true|false`.
- Setup steps for the owner: [`docs/NOTIFICATIONS_SETUP.md`](docs/NOTIFICATIONS_SETUP.md).

**Scheduled** (`/api/v1/cron/notify`): match / profile expiry reminders by web push and email (`RESEND_API_KEY` + `RESEND_FROM_EMAIL`). Without keys the channels are skipped (logged, not fatal). Texts in the 9 app languages (`server/notifications/copy.ts`); the language is the one saved with the web-push subscription (`profile.pushLocale`) or the Android device, otherwise `NOTIFICATION_LOCALE` (default `ru`). Names in the email HTML are escaped.

## Languages

Everything a person reads follows the app language (9 languages), including:
- browser-tab / task-switcher titles and descriptions (`server/i18n/page-metadata.ts`, from the `ttm-locale` cookie; the layout adds ` · Kairo`);
- first-message suggestions in the chat (stored in Russian in `icebreakers`, translated by `client/lib/icebreakers/translations.ts`; a suggestion added later without a translation is shown as stored) and the starters on the match screen (`client/lib/match-conversation-starters.ts`);
- the "conversation extended the match" note in the chat and the gesture for photo verification (`verifyGesture_*`).
In German, Spanish, Polish, Italian and Turkish a dating match is "Match" / "match" / "eşleşme", never the sports word (Spiel, partido, mecz, partita, maç). Test: `localization`.

## Android app & Google Play

Native shell (Capacitor 8, `mobile/`) around the hosted site; release build (not debuggable, no backups, HTTPS only, targetSdk 36, approximate location + notifications only), AAB signed with the upload key from GitHub secrets, automatic package checks in the workflow. Kairo start / offline screen when there is no internet or the server is down. Full guide, signing setup and the Play Console checklist: [`docs/ANDROID_RELEASE.md`](docs/ANDROID_RELEASE.md).

Public pages Google Play asks dating apps for: [`/delete-account`](http://localhost:3000/delete-account) and [`/child-safety`](http://localhost:3000/child-safety) (9 languages). The server refuses a date of birth under 18 and never shows such a profile; web checkout is off inside the Android app (Play billing policy). Tests: `play-policy`.

## Connection loss

`client/components/app-mode/connection-guard.tsx`: when the browser goes offline, or an API call fails / gets 502–504 and `/api/ready` confirms the server is down, a full-screen Kairo screen ("No internet" / "Kairo is temporarily unavailable") retries by itself (3 → 30 s, at once when the network returns), then hides, refreshes the data and says the connection is back. The same look as `public/offline.html`, which the service worker serves on network errors and 502–504, and which is the Android app's start / error screen. Tests: `connection`.

## Security

- Every `/api/*` route needs a session unless listed as public (`server/auth/middleware-auth.ts`); state-changing calls from another site are refused in middleware (CSRF) and again in `requireAuth`.
- Rate limits (Upstash Redis or memory): login per IP **and** per account, registration, password reset, account-deletion password tries, AI guide per user, messages, reports.
- Password reset revokes every refresh token (signs out all devices); reset links are one-time and stored hashed; "forgot password" answers the same for unknown addresses.
- Password recovery without email: if neither SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, optional `SMTP_FROM`) nor Resend is configured, "forgot password" answers `503 email_unavailable` (a site-wide fact, not per account) and the page points to support. An admin creates a one-time "set a new password" link in **/admin → Password reset** (`POST /api/admin/password-reset`, valid 24 h, one use) and hands it over; the user chooses the password, the admin never sees it. Test: `tests/e2e/password-reset.spec.ts`.
- Email templates escape user names (`escapeHtml` in `server/email/templates.ts`).
- As soon as any email provider is configured, `AUTO_VERIFY_EMAIL` stops applying (`server/email/auto-verify.ts`): new accounts must confirm their address before signing in. Logs show only masked addresses (`a***@domain`).
- Brevo path test: start the server with `BREVO_API_KEY`, `BREVO_SENDER_EMAIL` and `BREVO_API_URL=http://127.0.0.1:4010/v3/smtp/email`, then run `E2E_BREVO_MOCK_PORT=4010 npx playwright test tests/e2e/email-brevo.spec.ts` (the test plays Brevo).
- Redirect targets are same-site paths only (`//host` and `/\host` refused).
- The AI guide (`/api/pulse/chat`) takes only user / assistant messages of bounded size and uses the paid AI only for signed-in users within an hourly limit.
- Tests: `security` (IDOR on matches and blind dates, CSRF, SQL injection probes, stored XSS, open redirect, AI relay, login limits, password recovery), `fcm` (Android push token → signed send → dead-token cleanup).

## Moderation

- **Report** — `POST /api/v1/report` (production DB; localStorage fallback in demo)
- **Block** — `GET/POST /api/v1/block` — hides user from discover, expires active match
- **Unmatch** — `POST /api/matches/:id/unmatch` — expire match without blocking (chat safety menu)
- **Admin** — `GET /api/admin/reports` and `PUT /api/admin/verification/:id` with `x-admin-key` when `ADMIN_API_KEY` is set
- Reports are stored in the `reports` table for admin review. The report dialog has a free-text field "what happened" (up to 500 chars, required for the reason *Other*), saved in `reports.comment`.
- **Acting on reports** — in `/admin` each report shows the description, the reporter, the reported account (with its total number of reports) and buttons: *Block* (bans the account: `users.is_blocked`, all refresh tokens revoked — signed out within the 15-minute access-token lifetime, login refused, hidden from discover, likes and other people's chats; matches are kept), *Resolve*, *Dismiss*, plus an optional admin note. The *Closed* tab lists handled reports and lets an admin *Unblock*. API: `GET /api/admin/reports?view=closed`, `POST /api/admin/reports/:id` with `{ action: "resolve" | "dismiss" | "ban" | "unban", note? }` (admin only).
- **Chat delivery without a socket** — an own message is shown the moment it is sent (temporary id, swapped for the saved one when the server answers; quick messages are sent in order), and an open chat checks for new messages every 3 s while the page is visible (`pollServerMessagesForProfile`, re-renders only on change). With `NEXT_PUBLIC_SOCKET_URL` set, Socket.io delivers instead.
- **Demo profiles** (`profile.demo = true`, created by `scripts/db-seed-demo.mjs`) are shown to admins only — discover, map, incoming likes and the chat list hide them from regular users.
- **Admin accounts** — signed-in users with `users.role = 'admin'`, or with a **verified** email listed in `ADMIN_EMAILS` (comma separated; the role is then saved), open `/admin` and the admin API without a key. Settings shows an "Admin panel" row to them.
- **Admin UI** — open [`/admin`](http://localhost:3000/admin), enter your `ADMIN_API_KEY` (stored in `sessionStorage` for the tab only; never bundled in client code)
- **Admin look** — `/admin` uses the app's Quiet Luxury tokens (`app/admin/admin.css`, both themes): a back arrow to Settings, plain section cards, reports as rows separated by hairlines with *Resolved* as the one full-width primary action, status as a quiet outlined label. A few properties are `!important` only to beat the legacy global glass/input rules in `redesign-dark.css`.
- **Photo verification** — selfies are resized and stored in `verification_requests.selfie_url` (never under `public/`, which is world-readable and wiped on every Render deploy). Admins review them in `/admin` → "Photo verification" (`GET /api/admin/verification`, image via `GET /api/admin/verification/:id/selfie`, admin-only, `no-store`).

## Privacy of photos, location and conversations

- **Photos of other people** never travel inline in JSON. Without S3/R2 a photo is a data URL in `users.profile.photoUrls`; APIs return `/api/photos/<userId>/<index>?v=<hash>` instead (`server/photos/public-ref.ts`), served resized as WebP by `api/handlers/photos` to signed-in viewers only, not across a block and not before a blind date reached the full reveal. Saving the profile with these URLs restores the stored originals (`restoreOwnPhotoRefs`).
- **Discover** shows only profiles with at least one photo (the app already asks for one); `/images/no-photo.svg` is the fallback picture (the old `/placeholder-profile.jpg` did not exist and produced empty cards).
- **Uploads** are downscaled on the phone to 1280 px JPEG before upload (`downscalePhotoFile`).
- **Location**: other people get a point inside a ~2 km cell with a fixed per-user offset and a whole-km distance (`server/geo/fuzz.ts`); exact coordinates never leave the server. The distance filter also uses the approximate point (filtering by the real one would let someone narrow it down by moving their own position and radius).
- **Luvia AI**: a conversation is analysed (by any engine) only when **both** people turned on AI tips; `GET /api/matches/:id/connection-score` returns `consent` and no score otherwise; turning the setting off deletes stored analyses of the person's conversations.
- **Unread**: `/api/matches` includes `lastMessageAt` / `lastMessageFromPeer`; the dock badge counts conversations whose newest message is from the other person and newer than the last time it was opened on this device (localStorage).
- Tests: `photos-privacy`, `ai-consent`, `unread-badge`, `safety-flows`, `match-timer`, `back-navigation`, `subscription-consistency`, `blind-date-intro`.

## AI analysis

**Turning it on (free):** create a key at openrouter.ai (Keys → Create key; no card needed for `:free` models), add it on Render as `OPENROUTER_API_KEY`, redeploy. `/api/ready` then shows `"ai":"ok"` (never the key), and **/admin → AI analysis → Check** sends one tiny request and shows the reply time or the provider's error (e.g. `401` wrong key, `429` daily free quota used up, `404` model not available). **Model:** leave `OPENROUTER_MODEL` unset — the server picks the best free model OpenRouter currently lists (public `GET /models`, cached 6 h; only models with prompt and completion price 0, text in/out; instruction-following families first, then by context size) and remembers the one that answered. Free slugs change often (e.g. `openai/gpt-oss-120b:free` turned paid → `404 This model is unavailable for free`), so if the chosen or the configured model answers `404`/`429`/`503`, the next free one is tried (at most 4 per request, within its timeout). /admin shows the model in use and, when `OPENROUTER_MODEL` is set but unavailable, which free model replaced it. Paid models are never chosen automatically.

**What uses it** — all through one provider (`server/ai/provider.ts`) with per-person and app-wide daily limits, a timeout, a usage row in `ai_usage` (feature, model, token counts — never prompt or reply text) and a local fallback on any failure:

| Feature (`ai_usage.feature`) | Sent to the model | Needs consent |
| --- | --- | --- |
| `blind_date_report` — notes in the report after a blind date | the date's messages | both people's "AI tips" |
| `connection_analysis` — sync / chemistry / one-line insight in a match chat (every 5th message) | the last 24 messages + reply-time signals | both people's "AI tips" |
| `match_game_questions` — fresh questions for chat games | game type, languages, earlier questions only | — |
| `pulse_chat` — the Kairo AI guide chat | what the person writes to the guide | — (their own text) |
| `admin_check` — the check button in /admin | a fixed "reply OK" prompt | — |

**Limits:** `AI_DAILY_LIMIT_PER_USER` (default 5 per feature; the guide chat 20), `AI_DAILY_LIMIT_PER_USER_<FEATURE>` for one feature (e.g. `AI_DAILY_LIMIT_PER_USER_PULSE_CHAT`), `AI_DAILY_LIMIT_GLOBAL` (500 per feature for the whole app); admins have no per-person limit. OpenRouter's own free quota is small (about 50 requests a day without purchased credits) — over it the provider answers `429` and features quietly fall back to local logic; the last error is shown in /admin.

**Admin view:** /admin → *AI analysis*: connected or not and the model, requests per feature in the last 24 h, how many people turned on AI tips, the last provider error, and *Check*. API: `GET /api/admin/ai`, `POST /api/admin/ai` (admin only). Test: `tests/e2e/ai-admin.spec.ts` (runs on the deterministic test provider, `AI_TEST_PROVIDER=1`, never on Render).

## Games for two in a match chat

The Blind Date games (This or That, Mind Reader, Two Truths and a Lie, Without Masks, Perfect Date, Spark, Compatibility) can also be played in a regular match chat, plus four chat-only games: **Finish the phrase** (3 open sentences), **Would you rather** (5 dilemmas), **How well do you know me** (4 answer-and-guess questions) and **Red flag or green flag** (6 situations). `BLIND_GAME_KEYS` / `CHAT_GAME_KEYS` in the catalog decide where each game is offered; texts for all 9 languages are in `client/lib/blind-date-games-text.json` (a test checks every prompt). A "Play together" bar above the composer opens a sheet with the games; during a game the bar shows the progress and "Your turn" / "Waiting for …" / "… invites you to play".
- Same catalog and engine (`server/blind-date/games/*`), shared UI (`client/components/games/pair-games.tsx`, also used by Blind Date).
- Stored per match in `match_game_sessions` (migration 034, additive); one active game per match; only the two people of the match; answers hidden until both answered; a game of an expired match is closed and no new one can start.
- API: `GET/POST /api/matches/:id/games`, `POST …/games/answer`, `…/skip`, `…/end` (each returns the new snapshot). The other person gets a push "… invites you to play" (at most once per match per hour).
- **AI questions:** when a chat game starts, the AI writes fresh questions (Would you rather, This or That, Spark, Red/green flag, How well do you know me, Mind Reader, Finish the phrase, Without Masks — structured games keep their rounds) in the starter's language and the other person's (`server/match-games/ai-questions.ts`). It gets only the game type, the languages and the questions this couple already played — no names, profiles or messages. Replies are checked (round / option counts, lengths, no links or contacts, no repeats of earlier questions); red/green-flag answers are always the app's own labels. Shared AI provider and daily limits (`AI_DAILY_LIMIT_PER_USER`, `AI_DAILY_LIMIT_GLOBAL`, feature `match_game_questions`). Without AI (no `OPENROUTER_API_KEY`, over the limit, slow or invalid reply) the built-in questions are used, the ones not played yet first. The game header shows an "AI" badge when the questions are AI-written.
- The game ends on the last answer, so the summary lists every round with both answers (the last round included), not only the score.
- Tests: `match-games`.

## Chat message reactions

Tap the other person's message (works with a finger; a swipe still replies) → a row of emoji (❤️ 😂 🔥 😮 👍, `shared/types/reactions.ts`); the chosen one sits on the bubble's corner, the same emoji again removes it. One reaction per person per message, only on the other person's messages, only while the match is alive.
- Stored in `match_message_reactions` (migration 035, additive; rows go with the message). `POST /api/matches/:id/reaction {messageId, emoji|null}` (400 own message / unknown emoji, 404 not your match, 410 expired); `GET /api/matches/:id` returns `reactions: {mine, theirs}` per message.
- Shown at once and undone if the server refuses; the other person's open chat picks it up on its next poll (or the realtime event).
- `GET /api/matches/:id` returns the newest 200 messages (oldest first) — it used to return the oldest 50, so a long chat lost its newest messages on refresh.
- Tests: `chat-reactions`.

### Chat and the iPhone keyboard

`useKeyboardViewport` publishes the visible area (`--kb-vh`, `--kb-vt`, `html[data-kb]`). While the keyboard is open the chat room is `position: fixed` to that area (the tab panel's `will-change` is dropped then, or "fixed" would be relative to the panel). iOS also scrolls the page under the keyboard, which used to push the room up — header under the status bar and an empty band between the message field and the keys; the hook now measures where the room really is and puts the difference into `--kb-shift`. Test: `chat-keyboard`.

## Design audit fixes (batch 1)

- **Settings tabs:** on a phone all four tabs sit on one line. The open tab has an underline and stronger ink. A narrower phone rule used to override the active style. The light theme no longer draws boxes around the tabs and lists. Covered by `tests/e2e/settings-tabs.spec.ts`.
- **Inner page header** (settings, notifications, privacy, terms): a full-width strip with a hairline, like the app screens, instead of a floating bordered box.
- **Privacy / Terms:** the pink "LEGAL" label is removed, and links use the theme accent. The legal text itself is still English only.
- **Interests step (/welcome):** a taller fade in the page colour under the "Next" button, so chips no longer show as a half-cut row.
- **Profile edit:** the header does not repeat "My profile" above "Edit profile". The "Main" label on the first photo sits on a dark pill and is readable on any photo.
- **Likes tab:** photo tiles scale with the screen height, so "Open Premium" stays above the dock.

## Design audit fixes (batch 2)

- **Start page, sign-in, sign-up, password reset in the light theme:** these screens stay dark on purpose. The start-page headline, the back arrow and the logo link keep light ink, and the language switcher keeps its dark pill. Before, they took the light-theme colours and almost vanished on the dark background. Covered by `tests/e2e/theme-auth.spec.ts`.
- **Chat header, light theme:** the AI button is violet on a soft tint instead of white on pale lilac.
- **Map, light theme:** the "you" marker is in Kairo violet, so it is easy to find on the lilac map.

## Blind Date ("Feel first. See later.") — in development

Ten-minute anonymous dates between two compatible people. Plan and phase status: [`docs/BLIND_DATE_PLAN.md`](docs/BLIND_DATE_PLAN.md).
Phases 1–5 are implemented: backend, the screens at `/app/blind-date` (mask icon in the bottom bar), the progressive photo reveal, the mini-games (Chat | Games tabs in the room) and the Connection Report after the date.

- Tables: migration `database/migrations/030_blind_dates.sql` (additive only).
- Domain: `server/blind-date/rules.ts` (pure rules: timers, progress, reveal stages, message checks) and `server/blind-date/service.ts` (eligibility, queue + matchmaking, rooms, decisions).
- API (signed in; rate limited per user):
  - `GET /api/blind-date/state` — queue / open room (reconnection) and eligibility
  - `POST /api/blind-date/queue` `{ lang, languages? }` — join or keep waiting (poll every few seconds); `DELETE` — stop searching
  - `GET /api/blind-date/rooms/:id?since=<version>` — room snapshot (first name, age, common interests, progress, messages); `{ unchanged: true }` when nothing changed
  - `POST /api/blind-date/rooms/:id/messages` `{ body }` — links, e-mails, phone numbers and messenger handles are rejected (`422 contact_details`)
  - `POST /api/blind-date/rooms/:id/reveal` `{ consent }` — mutual reveal consent
  - `POST /api/matches/:id/reveal-photo` `{ consent }` — after a blind-date match whose reveal stayed below 100 %, both people agree in the regular chat to show their photos (`server/blind-date/photo-reveal.ts`, migration `032`); photos stay hidden until both agreed and cannot be hidden again afterwards.
  - `GET /api/blind-date/rooms/:id/photo` — the other person's main photo rendered on the server for the unlocked stage (25 / 50 / 75 % are rebuilt from a tiny downscale + blur, so the detail is not in the bytes; 403 without mutual consent). The original URL is never sent.
  - `POST /api/blind-date/rooms/:id/decision` `{ decision: "continue" | "pass" }` — after the date; both Continue → normal match with the 24 h timer
  - `POST /api/blind-date/rooms/:id/leave`, `POST /api/blind-date/rooms/:id/report` `{ reason, comment?, block? }`
  - Games: `POST /api/blind-date/rooms/:id/games` `{ game, category? }`, `…/games/answer` `{ sessionId, round, answer }`, `…/games/skip` `{ sessionId, round }`, `…/games/end` `{ sessionId }` — the room snapshot carries the game state (`game`, `gamesPlayed`)
  - `GET /api/blind-date/rooms/:id/insights?lang=xx` — Connection Report after the date (cached per person). Local facts always; AI notes only when both people turned on "AI tips" (Settings → Privacy), a provider is configured and the daily limits allow it (`AI_DAILY_LIMIT_PER_USER`, `AI_DAILY_LIMIT_GLOBAL`). The reply is validated and filtered (no diagnoses, no compatibility percentages); usage is recorded in `ai_usage` without any text.
- Progress: up to 75 % from mutual messages, +15 % per finished game; 100 % needs a shared game.
- Rules: 18+ (birth date), explicit consent to sensitive data, mutual gender / age / distance preferences, a shared language, no blocked pairs, no pairs where someone passed the other in the feed, the same pair at most once per day (`BLIND_DATE_REMATCH_DAYS`); distance only ranks candidates (closer first), it does not exclude anyone, one open room per person (advisory lock + unique indexes). Timers are computed on the server; `/api/v1/cron/tick` also closes expired rooms.
- Free daily limit: `BLIND_DATE_FREE_DAILY` (default 10); Premium users are not limited. No payment is required.
- Tests: `tests/e2e/blind-date.spec.ts` (two real users against Postgres).

## Analytics funnel

Client events fire to `POST /api/v1/analytics/event` via `trackEvent()` (server logs + Vercel Analytics in production):

**Core funnel:** `register`, `login`, `swipe_like`, `swipe_pass`, `match_created`, `message_sent`, `match_expired`

**Once-per-user milestones:** `register_complete`, `profile_complete`, `first_swipe`, `first_match`, `first_message`

Set `NEXT_PUBLIC_ANALYTICS_DISABLED=1` to silence beacons in local dev.

## Phase 3 (scale)

- **Realtime** — polling `/api/realtime/*` for typing + presence; optional Ably/Pusher env (see `.env.example`)
- **Billing** — Stripe Checkout for Premium/VIP when `STRIPE_*` keys are set; **Customer Portal** (`POST /api/billing/portal`) lets subscribers manage/cancel from Settings; demo shows “Coming soon”

### Stripe billing (test mode)

1. Set `STRIPE_SECRET_KEY`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, and `STRIPE_WEBHOOK_SECRET` in `.env.local`.
2. In [Stripe Dashboard → Settings → Billing → Customer portal](https://dashboard.stripe.com/test/settings/billing/portal), enable the portal (cancel subscriptions, update payment method).
3. Forward webhooks locally: `stripe listen --forward-to localhost:3000/api/billing/webhook` (copy `whsec_…` into `STRIPE_WEBHOOK_SECRET`).
4. Subscribe via landing pricing → complete Checkout with test card `4242 4242 4242 4242`.
5. Open **Settings** → **Manage subscription** → redirects to Stripe Customer Portal.

| Endpoint | Method | Auth | Response |
|----------|--------|------|----------|
| `/api/billing/checkout` | POST | session cookie | `{ url, sessionId }` |
| `/api/billing/portal` | POST | session cookie | `{ url }` |
| `/api/billing/subscription` | GET | session cookie | `{ plan, status, currentPeriodEnd }` |
| `/api/billing/webhook` | POST | Stripe signature | `{ received: true }` |

Webhook events handled: `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`.

## Housekeeping

Code from earlier designs is removed rather than kept around (last pass: dead CSS rules, ~85 unused `@keyframes`, six comment-only stylesheets, 15 unused translation keys, three one-off migration scripts and the unused `@eslint/eslintrc` package): files that no screen imports, CSS rules for classes no longer in the markup, translation keys no code reads (in all 9 languages), unused npm packages and outdated phase notes in `docs/`. To repeat the check, build the import graph from the route files (`app/**/page|layout|route…`, `middleware.ts`, `scripts/`, `tests/`) and look for files outside it.

## Performance

Key images use `next/image` with lazy loading below the fold. Heavy app shell is dynamically imported on `/app`.

**Request budget (the free Render instance has 0.1 CPU, so every extra request queues):**

- Identical concurrent calls share one request (`client/lib/inflight.ts`): `/api/me`, `/api/subscription`, `/api/likes/incoming`, and the `/api/ready` mode check (cached for 10 min per tab).
- `/api/me` starts in parallel with the mode check instead of after it.
- Back on the feed within 5 min, the app shell renders at once from the last confirmed session and re-checks `/api/me` in the background (`getRecentMe`).
- The client router keeps dynamic screens for 30 s (`experimental.staleTimes.dynamic` in `next.config.mjs`), so tab switches stop re-requesting and re-prefetching every dock link.
- Profile activity is synced to the server at most once a minute (explicit "extend/revive" bypasses it).
- No screen is prefetched on launch: dock links use `prefetch={false}` and prefetch on touch (`useDockLink` in `client/components/app/bottom-nav.tsx`). Before, each launch made ~7 full server renders of screens the user might not open.
- Feed tabs (`/app?tab=…`) are one page rendered in the browser: switching only updates the URL (`history.pushState`), with no server request; Back still walks the tabs.
- Fonts (30 days) and brand images in `public/` (7 days) are cached by the phone (`headers()` in `next.config.mjs`) instead of being revalidated on every launch.
- Vercel Analytics / Speed Insights render only on Vercel (`VERCEL=1`); on Render they were two 404s per page.
- The notifications bell polls only while the app is on screen.
- Regression test: `tests/e2e/app-requests.spec.ts`.

**Download budget:**

- Translations: the page language (merged with its fallbacks) is a separate file, `/i18n/<locale>.<content-hash>.js` (`app/i18n/[file]/route.ts`, generated at build time), loaded in `<head>` and cached by the browser for good; its name changes only when a text changes. It is no longer inlined into every page (HTML ~194 KB → ~32 KB). Server rendering reads the same dictionary via `client/lib/i18n/messages-server.ts`. If the file fails to load, `I18nProvider` downloads the language itself before showing the page. Another language is downloaded on demand as its own chunk (`client/lib/i18n/messages.ts`). Test: `tests/e2e/i18n-lazy.spec.ts`.
- Global CSS: rules whose classes are not used by any code reachable from a page were removed (~190 KB raw; main stylesheet 70 → 52 KB gzipped). Checked by pixel-comparing 64 screenshots (16 screens × app/website × dark/light) before and after.
- Sentry in the browser is downloaded only when `NEXT_PUBLIC_SENTRY_DSN` is set at build time (`instrumentation-client.ts`). Server-side Sentry still uses `SENTRY_DSN`.
- Feed tabs: `/app` ships with the swipe feed only; chats, likes and the map are separate chunks loaded on demand and warmed up when the browser is idle (`usePreloadTabs` in `client/components/app/app-shell.tsx`). Components behind `NEXT_PUBLIC_TTM_EMOTIONAL_OS` load only when the flag is on.
- `socket.io-client` is downloaded only when `NEXT_PUBLIC_SOCKET_URL` is set (`client/lib/realtime/socket/socket-client.ts`); without it chat uses REST + polling.
- Logos pass `sizes`, so phones get a ~384 px image instead of the 1200 px one.
- Keep-alive: an external pinger (e.g. cron-job.org) calls `GET /api/health` every 5 min so the free instance does not sleep.

**Lighthouse targets (mobile, production build on 4G):**

| Metric | Target |
|--------|--------|
| Performance | ≥ 80 |
| Accessibility | ≥ 90 |
| Best Practices | ≥ 90 |
| SEO | ≥ 90 |
| LCP | < 2.5 s |
| CLS | < 0.1 |

Run `npm run build && npm run start`, then audit with Chrome DevTools → Lighthouse (or PageSpeed Insights against your deploy URL).

## CI

GitHub Actions (`.github/workflows/ci.yml`) runs on push/PR to `main`: install → lint → typecheck → build → Playwright smoke tests.

## "Сутки" design (previous; superseded where it differs from the section below)

New visual direction: the 24 hours of a match shown as the sky, from dawn to night. Screens move to it one by one.

- **Start page (`/`)** — the night sky just before dawn in both themes: deep indigo with stars, a warm glow rising behind the buttons. The particle animation (faces → kiss → Kairo mark) is kept and now glows warm, like sunlight. The approved Kairo logo is unchanged.
- **Feed (`/app`)** — the header shows a short line instead of the logo — «Успей влюбиться» (in each of the 9 languages, e.g. “Love won’t wait”); the page behind the photo card is the sky: the night sky in the dark theme; in the light theme it follows the phone's clock (`html[data-kr-sky]`: dawn 4–11, day 11–17, evening otherwise; set before first paint and rechecked every 5 minutes in `lv-theme.ts`). The card keeps its shape (full width, rounded bottom). Name and like button in Cormorant Garamond, warm-light like button, the top bar floats on the sky. Light-theme fixes: the hourglass hint is no longer a white square (its class `lucide-hourglass` matched an old `[class*="glass"]` rule) and the filter button is visible.
- **Feed layout as in the mockup** — a greeting for the time of day with the sun (light theme) or the moon (dark theme) on the sky (`SkyGreeting`: morning 4–11, day 11–17, evening 17–22, night; 9 languages) replaces the logo bar on the feed; the photo card sits inside the sky with side margins and fully rounded corners; below it only pass (thin ring) and like (dark-ink pill on the light sky, warm pill on the night sky). Rewind and super like are hidden on the feed for now (their code is unchanged).
- **Bottom dock (all app tabs)** — a floating pill (night-sky / warm light), icons only, the active tab a filled pill with its name; coral badges. The bar keeps its place at the bottom; `--ttm-dock-height` grows by the 0.45rem of air under the pill.
- **Chats list** — fresh time rings are drawn with the pink → blue orbit gradient (set as an inline style, since a CSS stroke would override the SVG attribute); avatars sit in an orbit-gradient rim; the time-left pill has an orbit rim (warm red → orange in the last hours); the unread count, the notifications and location banners' buttons and the chat room's send button use the pink → orange gradient.
- **Type** — Cormorant Garamond — a thin, high-contrast serif (SIL OFL, self-hosted in `public/fonts/cormorant`, Latin + Cyrillic, light 300–400 only) for headlines, big numbers and main buttons via the `kr-sky-display` class; Manrope stays for body text.
- **Match screen** — a real mutual like opens «Над вами взошло солнце»: dawn sky (light theme) or night sky with the dawn glowing at the horizon (dark theme), both photos overlapping, hours and minutes left (24:00), one opening line on phones, the main button «Написать: {name}» and «Продолжить знакомства». It also opens when the match was the last card in the feed.
- **Chats** — the list sits on the same sky as the feed, title in Cormorant Garamond, the 24-hour hint under it. Conversations are grouped: «Скоро закат» (under 4 hours left) and «Впереди ещё день»; on the right of each row a small sky shows the hours left (night under 4 h, evening under 12 h, day before that; a snowflake while frozen). Conversations without a timer (Kairo AI) follow in their own block; unread messages show as a warm dot with the number by the name. The horizontal strip of rings was replaced by these groups.
- **Likes** — «Вам симпатизируют» in Cormorant Garamond on the same sky, with the line about the shared day under it. The people who liked you are big photo tiles two per row with name and age and a warm heart to like back; without Premium the tiles are blurred and nameless, with the count and «Открыть Premium» below. Liking back a real person now sends a real like (before, it only looked among demo profiles and did nothing) and opens the sunrise match screen.
- **Profile** — your photos across the top with «Профиль» over it and a settings button; swipe or tap the right/left side to move between them, one bar per photo shows where you are; then name and age in Cormorant Garamond, the city, your story and interests centred under it (interests saved on the server show too, e.g. after signing in on a new phone), and an outline «Редактировать профиль». Completeness, live matches, Premium and the settings rows follow on the same sky.
- **Map** — on the sky, title in Cormorant Garamond; the radar draws on the sky itself (thin warm rings, you as a warm dot, people as photos with a light rim); the chosen person stays a photo card with a warm «Открыть».
- **Conversation** — the open chat lets the sky through. The name and the clock are in Cormorant Garamond, the time left is a thin warm line; your messages take the solid pill colour of the feed's main button, theirs are soft panels; the message field and send button match.
- **Settings, notifications, about, payment result** — the same sky, title in Cormorant Garamond, the theme's ink for text, soft panels; the chosen tab and theme option take the solid pill colour. `kairo-redesign.css` is loaded in app mode for every page, so the sky colours exist everywhere.
- **Blind date, profile edit, Premium** — the same sky and ink; titles and the 30:00 minutes in Cormorant Garamond; main buttons are the solid pill (Save, «Начать»). The Save bar fades into the bottom of the sky.
- **Sign-in, sign-up, password recovery** — the night sky of the start page in both themes, title in Cormorant Garamond, the start page's warm-light pill button with dark text and warm links; the sticky step buttons fade into the sky.
- **Feed paging** — gender, age and distance are checked after a page of candidates is read, so the server keeps reading pages (up to 10 per request) until it has enough cards; before, a page with nobody who fits ended the feed even when people who fit came later.
- **Tests** — `tests/e2e/feed-sutki.spec.ts` (sky per theme and per time of day, Cormorant Garamond name and button, hint, dock pill); `tests/e2e/home-sutki.spec.ts`: night sky behind the page in both themes, Cormorant Garamond actually loaded for the Russian headline, button colours, no dark band under the page in the iPhone home-screen app; `tests/e2e/match-sutki.spec.ts`: mutual like through the feed UI opens the sunrise screen in both themes (headline, photos, clock, colours, everything fits the screen) and «Написать» opens the chat; `tests/e2e/chats-sutki.spec.ts`: three conversations with 2, 8 and 22 hours left land in the right groups with the right sky in both themes, and a row opens the conversation; `tests/e2e/likes-sutki.spec.ts`: three incoming likes are blurred without Premium and shown by name with Premium in both themes, and liking one back opens the match screen; `tests/e2e/profile-sutki.spec.ts`: profile layout, server-saved interests, colours in both themes, and the edit button opens the form; `tests/e2e/theme-chat.spec.ts` checks the sky and the ink of the open chat and the map in both themes.

## "Quiet Luxury × Romantic Tech" design (previous; its layout rules still apply, colours and type are replaced by "Orbit" below)

Replaces the "Сутки" sky look below wherever the two differ. Business logic, API, database and features are unchanged.

- **Tokens** — `client/components/app-mode/kairo-ql-tokens.css` is the single source of colour, type and geometry (`--ql-*`); the older `--lv-*` / `--kr-*` families are mapped onto it. Dark: background `#15132B`, surfaces `#211C38` / `#302746`, lines `#383149`, text `#F5EBDD` / `#A39DB3`, primary action cream `#F5EBDD`, secondary accent lilac `#B9A7E0`, success `#83B5A0`, error `#D88C91`. Light: light blue `#D6E3F5`, pale blue surfaces `#E9F0FA`, ink `#211C38`, primary `#2A2346`, lilac `#6B58A8`. One calm background in each theme (no time-of-day sky, no neon gradients). Browser bar colour follows (`lv-theme.ts`, manifest).
- **Type** — Manrope for everything functional (titles 28, names 26–28, body 15.5, meta 13.5, buttons 15.5/600, tab labels 11); timers use tabular digits. Cormorant Garamond only for emotional lines: the feed tagline, the blind-date title, the match headline, the start page, Premium.
- **Geometry** — 20 px gutter, 4/8/12/16/20/24/32 spacing, buttons 50 px / radius 15, cards radius 18, icons 22 px, tap targets ≥ 44–48 px.
- **Logo** — `client/components/brand/kairo-mark.tsx`: a flat one-colour version of the heart-hourglass mark (`currentColor`) used inside the interface (top bar, settings navbar via `Logo`, empty states). The metallic artwork stays on the start, sign-in and loading screens.
- **Top bar / tab bar** — one top bar: mark (+ tagline on the feed), likes and notifications as 44 px outlined buttons. The bottom bar is five equal tabs with labels always shown and a thin lilac line over the active one (`app-dock.css`).
- **Feed** — photo first; the empty state is «Пока нет новых анкет» with «Изменить параметры поиска» (opens the filters) and «Дополнить профиль» / «Сбросить фильтры».
- **Chats** — compact rows (52 px avatar, hairline dividers), a small time-left label (`.ql-left`: hours, `∞` for matches without a deadline, a snowflake when frozen, marked in the last hours); groups «Скоро закончатся» / «Активные знакомства»; Kairo AI in its own «Ассистент» group; Premium as one outlined line, not a chat row. The 24-hour explanation shows only in the empty state.
- **Profile** — no big «Профиль» title; photo, then name + age, city and status, a small «Изменить» button, «О себе», interests as small chips, a plain completeness bar with one next step, then one row to **Settings**. Settings (`/settings`) holds account, language, support, about, privacy, notifications, subscription, admin (admins only) and logout.
- **Blind date** — compact intro: tagline, serif title, one paragraph, the 30:00 minutes in Manrope next to their label, four short rules, English option and the free-dates count; the start button is sticky so it is on screen on short phones.
- **Map** — hairline radar rings, smaller photo pins with a thin rim, a compact card for the chosen person; positions stay approximate.
- **Start page, sign-in, sign-up, password recovery** — follow the theme: a calm night in the dark theme (faint stars, a soft lilac light at the bottom, no pink dawn), pale blue with dark ink and a deep-violet button in the light theme. The particle animation draws warm light on the dark background and violet ink on the light one (`particle-scene.tsx`). The metallic Kairo logo stays on these brand screens.
- **404 / error pages** — one calm `StatusPage` (`client/components/system/status-page.tsx`) with the flat mark, translated in 9 languages; the old neon pink/magenta gradients are gone from these pages, the story and memories pages, the share image and shared CSS.
- **Copy** — consistent «вы» in Russian and Ukrainian; marketing phrases replaced by plain ones; all strings in the 9 locale files.
- **Tests** — the design specs (`feed-sutki`, `chats-sutki`, `likes-sutki`, `match-sutki`, `profile-sutki`, `home-sutki`, `theme`, `theme-chat`, `location-banner`) check the new colours, fonts, the five-tab bar and the compact time labels; `admin-account` checks the admin link in Settings.

## "Orbit" design (current)

Direction D of the redesign, colour scheme 4 "Nebula": the people of the day circle around you, time is a ring, a match is two orbits crossing. Layout, business logic, API and database are unchanged; the "Quiet Luxury" geometry above still applies.

- **Palette ("Nebula")** — one source, `client/components/app-mode/kairo-ql-tokens.css`. Dark: the sky is `--ql-nebula` — three clouds of gas (pink `#FF4FA0`, blue `#4D6BFF`, orange `#FF9A3C`) over `#0B0A16`; surfaces `#16142B` / `#1F1C38`, text `#F6F3FF` / `#B2ACC8`. Orbits and photo rims shimmer pink → blue (`--ql-orbit-grad`); the one action that matters glows pink → orange (`--ql-accent-grad` over solid `--ql-accent` `#FF5FA2`, dark ink `#1A0A17` for contrast). Links and active marks pink `#FF7AB8` (`--ql-lilac`), time left blue (`--ql-mint`), hours running low orange (`--ql-sand`). Light: pearl `#F6F3FB` with the same clouds, softer; ink `#1B1630`; primary deep pink `#C2307A` (white text) with a pink → violet gradient. Browser bar and manifest `#0B0A16` / `#F6F3FB`. Older styles keep their original violet tones, which sit in this palette; the approved Kairo logo is unchanged.
- **Type** — Onest (SIL OFL, variable 200–700) for everything, self-hosted in `public/fonts/onest` (latin, latin-ext, cyrillic, cyrillic-ext; latin + cyrillic preloaded). `--kr-font`, `--kr-font-sky` and `--ql-font` / `--ql-serif` all point to it.
- **Daily picks** — `client/components/app/daily-orbit.tsx`: "You" in the centre, three dashed orbits. The orbit says how near the person lives (≤ 5 km, ≤ 30 km, further; by rank if the distance is unknown), the size how much you have in common. Each person is placed at the angle with the most room around their photo and name (`orbitLayout`), so nobody overlaps. Tap a person to see them in the glass card below (name, age, the AI or facts line); the arrow opens the profile. Decided people get a small badge. The finished-day view keeps the list.
- **Chats** — `client/components/chat/chat-time-rings.tsx`: one ring per live match above the list (up to 5), the arc is the share of the 24 hours left (pink → blue, orange under 6 h, red in the last hours, dotted when frozen); next to it the match that ends first, with the same time label as its row.
- **Match** — two crossing orbits (blue for them, pink for you) with the photos over the nebula, «Ваши орбиты пересеклись», the 24:00 timer and the gradient «Написать» button.
- **Start page** — the particle animation (two faces meeting) sits inside an orbit drawn as a 24-hour dial: 24 ticks, a pink → blue arc for the time left of the illustrative countdown and a small star running at its end (`DayOrbit` in `client/components/home/kairo-home.tsx`); the timer is plain text under the ring; the sky is the same nebula. The approved Kairo logo is unchanged.
  - Audit fixes: the sky fills the whole screen on tablets and computers (the content stays a phone-wide column; side padding grows instead of the page being boxed in); subtitle, timer caption, facts and the sign-in line are at least ~12.5px as drawn; the sign-in link has a 44px tap area and the language switcher is full size. The animation starts gathering at once (faces by ~3 s, kiss ~6 s, the mark ~9 s, a 12.8 s loop with only a short scattered pause); the shapes are scaled to fit inside the day orbit and particles fade out softly at the ring. The signed-in intro in the app now leaves after 7.4 s.
- **Zoom** — pinch-zoom is allowed on the website (accessibility); the Android app and the installed PWA turn it off with an inline script in `app/layout.tsx` (it adds `maximum-scale=1, user-scalable=no` to the viewport tag only there).
- **Sign-up audit fixes** — the four sign-up steps use the Orbit look in both themes: picked choices and chips get the orbit-gradient ring (they report `aria-pressed`), "Back" is an outlined pill, consent checkboxes are visible 24px boxes with a 44px touch area, errors and hints are at least 13.5px. Each step opens at its top; a failed step scrolls to its first error. The progress bar has an accessible name ("Характер · 3/4"). Sign-in and reset share the error size and a themed "remember me" box.
  - Location: the city shown after "use my location" is the nearest city from the built-in list (`nearestCityId` in `client/lib/cities.ts`, within 40 km) — no request leaves the device. This replaces a reverse-geocoding call the CSP blocked. A loop between the profile city sync and the location-settled event (it crashed sign-up with "Maximum call stack size exceeded") is fixed with a position ref in `use-user-location.ts`.
  - "Looking for" follows "I am" (man → women, woman → men, other → everyone) until the person picks it by hand; then their choice stays.
  - `tests/e2e/register-flow.spec.ts` walks the whole sign-up UI to `/welcome` with no page errors and checks the light theme.
- **Welcome audit fixes** — a profile with no photo is not "ready" any more (`isProfileReady` in `client/lib/welcome-routing.ts`: strength ≥ 75 and at least one photo). A text-only profile used to score 80 on strength and skip welcome, so new users landed on the feed gate without ever seeing the photo step or the "how it works" slides. Onboarding: the 24:00:00 dial lost its box (a white rectangle in the light theme); the rules slide puts like at the centre with boost and Premium on the outer orbit; done progress segments keep the orbit gradient in the light theme; "Next" before the step is filled is a quiet outlined pill; the name field has a label, the bars an accessible name; no small logo link back to the landing page. Feed gate: the bar fills from the left by how many items are done, the missing item is a row that opens the editor (`/profile?edit=1`), done items are quiet instead of struck through.
- **Profile editor audit fixes** — every chooser in the editor (gender, looking for, interests, vibes, energy, intention, mood, communication, connection) shows a pick with the same orbit ring; several were white on white in the light theme (a container rule outranked them). "Looking for" moved from a dropdown at the bottom to chips right under "I am". "Dating goal" starts from the intention given at sign-up (serious → serious, friends first → friendship) instead of "Don't know". The location line shows the nearest city ("Near Bar", key `profileGeoNear`, 9 languages) instead of raw coordinates. Labels for the bio, the "small touch" field, the goal select, ages and the distance slider; hints at least 13.5px; 44px touch areas for the back link, settings, photo delete and chips.
- **Feed audit fixes** — in the full feed the filter button sat over the card's top corner and its story bars; it now stands in the «‹ Today's picks» row, on the page surface in both themes (44px, like the back link). The tap hint on the photo is 14px. Cities stored with a capital letter ("Kyiv") show as the localized name. Interests in the profile details are translated, and the common-interest chips are 12px instead of 10px.
- **Blind date audit fixes** — without the data consent the screen now asks for it on the spot (the same dialog as in the feed; «Give consent», 9 languages) instead of sending people to the feed. Light theme: the progress track is visible, the report form has themed radios and checkbox (not black discs), «Date report» and «Report» are readable. In the games tab the reveal button no longer runs off the edge. Labels at least 13.5px (a global `small` / `*__hint` rule forced 11px), 44px chat/games tabs, named sheets and a focusable chat log.
- **AI Connection fixes** — messages sent through the server (the app's normal path, REST and socket) never queued the AI analysis: only the offline "message-sent" report did. Now every 5th message queues it on both paths. If a 5th message passed before both people turned AI tips on (or the AI call failed), opening the AI screen catches up once for the current count. The waiting text shows the server's count ("every 5 messages; the chat has 3, next rating in 2", 9 languages). The screen follows the theme (it was a night background with light-theme text).
- **Welcome hub and blind-date leftovers** — the welcome hub (`/welcome?stay=1`) kept a night card in the light theme with dark text on it; the card now uses the theme surface, the name on a photo cover stays light, a list city id stored as a typed city shows as its name ("bar" → "Бар"), and chips, stats, tips, the timer and step labels are at least 13px with 44px links. Blind date: the reveal button reads «Открыть фото» (no "Согласен(на)"), and after the date the header says «Осталось на решение» so the ring is not mistaken for the date timer (9 languages).
- **Map audit fixes** — rings and pins share one square plane, so a pin sits on the ring for its distance and no ring is cut off; pins that would cover each other (or your own marker) are spread apart; the page no longer reserves the dock twice, so the person card reaches the dock; the scale label sits on the inner ring at 13px. The card shows the city in the app language and the real age: discover now falls back to `users.birth_date` when the profile JSON has no birthdate (it used to show "25"). A like from the map goes through the same path as the feed: a match opens the match screen, the like limit opens Premium, a failed send says so. A failed load shows «Не удалось загрузить карту» with a retry button (9 languages). Filters dialog: named, labelled fields, Escape closes it, ages are kept within 18–99 with "from" ≤ "to". Covered by `tests/e2e/map-screen.spec.ts`.
- **Chat keyboard on iOS 26** — in the installed app iOS 26 pans the visible area down by the keyboard height while drawing fixed elements against the visible area, so the conversation landed under the keys (an empty screen above). `useKeyboardViewport` now undoes the pan with `scrollTo(0, 0)` right after the keyboard opens (a few tries per opening), so both ways of drawing fixed elements agree. Admin page → «Диагностика клавиатуры» shows the measured numbers on that device while typing, for checking on a real iPhone. Covered by `tests/e2e/chat-keyboard.spec.ts`.
  - City names: a city picked from the list is stored on the server by its id and came back as the name, so profiles, cards, likes and chat headers showed "bar" instead of "Бар". `cityDisplayName` / `cityFieldsFromServer` in `client/lib/cities.ts` turn a list id into the localized name wherever the client reads a city from the server.
- **The other screens** — sign-in, sign-up, password reset, blind date, map, likes, premium, notifications, the chat room and the 404 page sit on the same nebula. Their main buttons use the pink → orange gradient; the marks on empty states (notifications, premium crown, 404) are circled by two thin pink → blue orbits with a star; the map's radar rings are drawn as orbits; the chat's time bar runs along the orbit gradient and turns warm in the last hour. The rules live at the end of `client/components/app-mode/kairo-ql-tokens.css`.
- **Type** — thin and small on every screen. Onest is offered only as weights 200–400 (`app/typography.css`), so any heavier request renders at most Regular; headlines, names and timers are Light 300. All letters are drawn about 11% smaller with `font-size-adjust: 0.47` (Onest's own x-height is 0.527): the layout and the computed font sizes stay as they were, so inputs keep 16px and iOS does not zoom. The bottom-bar labels keep a larger x-height (0.52) to stay legible.
- **Tests** — the design specs check the nebula sky, the pink accent and Onest; `daily-picks` checks the orbit (planets, "You", select, open); `chats-sutki` checks the time rings; `match-sutki` the new headline.

## Post-P1 roadmap

- **S3/R2 photo uploads** — implemented via `POST /api/user/photos/upload-url` when `S3_*` env is set; base64 fallback in demo mode

## License

Private — see repository owner.
