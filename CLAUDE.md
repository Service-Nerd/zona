# CLAUDE.md — Zonna Project Intelligence

This is the single source of truth for the Zonna codebase.
Read this before touching anything. All design, architecture, and
behavioural rules live here or in /docs.

> **Brand name history:** the product was launched internally as "Zona", renamed to "Vetra" in early 2026, and renamed again to "Zonna" in May 2026. The brand may rename again. Therefore: **never hardcode any brand name in code — always reference `BRAND.name` from `lib/brand.ts`**. In docs and comments, use the current name ("Zonna"). Older docs (ADRs, phase logs, dated audits) may still reference "Zona" or "Vetra"; treat those as the same product.

---

## Brand

### Positioning

> **Zonna is for runners who blur their zones — who go medium-hard on everything, never truly recover, and never truly push.**

Core truth: "You're trying hard. That's the problem."

Zone discipline is the product idea: commit to the zone you're in. Run easy when it's easy. Run hard when it's hard. The problem isn't that users go too fast — it's that they can't tell the difference between sessions because every run ends up in the same grey middle. Zonna removes that ambiguity.

### The three-line tagline system

| Line | Job | `BRAND` constant | Where it appears |
|---|---|---|---|
| **"Training plans that stop you overtraining."** | What the app does. Functional, discovery-facing. | `BRAND.appStoreSubtitle` — stored value is the 30-char `"Plans to stop you overtraining"` (Apple caps the subtitle at 30). | App Store subtitle, homepage social-share titles, paid ads |
| **"Slow down. You've got a day job."** | Who the app is for. The demographic hook. | `BRAND.tagline` | Login screen, loading screen, OG image, meta description |
| **"You can't outrun your easy days."** | How the brand sounds. Voice/personality moment. | `BRAND.brandStatement` | Privacy footer, App Store description (not login — tagline owns that space) |

**Homepage headline: `BRAND.marketingH1`**, "Training hard but not getting faster?" The runner's symptom, with the diagnosis in the line under it (founder, 2026-12-24). Not one of the three taglines. The page `<title>` keeps the "running plans" search term.

**Rules:**
- Never mix two taglines on the same surface
- Never rephrase them — they are locked strings
- `BRAND.name` is `'Zonna'` (parameterised — may change again). Never hardcode a brand name in any component, comment, or prompt. Interpolate from `BRAND.name`.
- When in doubt: discovery = #1, in-app = #2, voice moment = #3

**In-product voice anchor — `BRAND.voiceAnchor`: "Hold the zone."**
Use across push notifications, coach cards, and session prompts where the message is about zone commitment. This is the phrase that expresses the product's core discipline in the moment. Not for marketing copy. Not for the login screen.

**Secondary brand phrase (social/content only): "Train within the lines."**
For social posts and content marketing. More approachable register than the taglines. Never in the product UI — not parameterised in `lib/brand.ts`. If it appears in a component, remove it.

**All brand strings and pricing are parameterised in `lib/brand.ts`.** Never hardcode taglines, app name, or pricing values in components.

### Voice rules

Honest, slightly sarcastic, self-aware, encouraging without cringe.

| Works | Doesn't work |
|---|---|
| *"Bit keen. Ease it back."* | "You're crushing it!" |
| *"There it is. Don't ruin it."* | "Ready to conquer your run?" |
| *"Do nothing. It helps."* | "Beast mode activated" |
| *"Kept it under control."* | "Based on your data..." |
| *"Happens. Plan's been shifted."* | "Amazing job today!" |
| *"HR went high. Worth checking."* | Emojis in functional copy |

One sentence is better than two. Specific beats abstract. Never motivational.

**Marketing copy has two mechanical guards, because prose about a rule always drifts from the rule** (the homepage once claimed "four answers" against a ~15-question wizard and survived five wizard changes): `lib/marketing/noEmDash.test.ts` (below) and `lib/marketing/pricing.test.ts`, which fails the build if a `PAID_ONLY_ONGOING` gate has no row on `/pricing` or an argued omission. **Add a paid feature, update the pricing page.**

**No em dashes (`—`) in copy** (founder call, 2026-09-11). Use a colon, comma, semicolon or full stop. **En dashes (`–`) in ranges are correct and must be kept** (`6:30–7:30 /km`, `Zone 4–5`, `RPE 1–10`). Code comments are exempt. Enforced on **marketing** by `lib/marketing/noEmDash.test.ts` (**add any new marketing page to that test's `SURFACES` list**) and on the **app** by `lib/marketing/noEmDashApp.test.ts`, which guards **both string literals AND JSX text** under `components/` and `app/dashboard/`.

🔴 **This line used to promise "the app-side exception in `brand.md` § Punctuation". There is no such exception in that section** — the rule was site-wide and the guard was marketing-only, so for months the doctrine, the doc and the check disagreed three ways (`BRAND-EMDASH-APP-01`). The founder settled the scope on 2026-09-22:

> *"No em dash in text or spoken word. In descriptions for sessions it's ok. I just don't want it in sentences."*

So: **sentences the runner reads or hears, no em dash. Session descriptions, allowed.** Bare `—` as a no-value placeholder is typography, not prose, and is exempt — as are code comments, invariant messages, AI prompt text and console logs, each named with its reason in the guard.

⚠️ **The raw literal count was 544 and quoting it would have misled.** The runner-facing subset was **48 sentences across 13 files**. Measure the subset that matters before reporting a number.

🔴 **AND THE GUARD ONLY EVER SAW HALF OF IT, FOR A WEEK, BECAUSE OF THIS LINE.** Until 2026-09-29 the sentence above read *"guards every string literal"* — which was **exactly true** and is **not the same claim** as *"every sentence the runner reads"*, which is what the rule says. **A great deal of runner-facing copy is JSX text between tags, not a literal**, so 35 more sentences shipped past a green guard: *"Later — still flexible"*, *"Set to your goal — adjust to what you ran."*, *"Where your week actually went — by zone."* **The doc described the MECHANISM, the rule described the INTENT, and nobody compared them** (`NOEMDASH-JSX-TEXT-01`). The JSX pass has its own exemption list, because a mark joining two rendered values (`{label} — {day}`) is a separator, not a sentence.

---

## What Is Zonna?

A running training app for non-elite runners who overtrain.
Each user brings their own plan — race, distance, training phase. All
athlete-specific data (race, HR zones, name) lives in the plan JSON
and user_settings. Nothing is hardcoded to a specific person.

---

## Tech Stack

| Layer        | Tech                          |
|--------------|-------------------------------|
| Frontend     | Next.js (App Router)          |
| Backend      | Supabase                      |
| Deployment   | Vercel                        |
| Native shell | Capacitor (iOS) — see below   |
| Plan data    | Supabase `plans` table (`plan_json`) |
| Auth         | Supabase Auth                 |
| Fitness API  | Strava (free tier)            |
| Dev machine  | Mac Mini                      |

- Supabase project ID: `wkppmpsvqkaxbekdgzdm`
- 🔴 **PRODUCTION IS QUERYABLE FROM HERE. A MISSING CONNECTOR IS NOT A MISSING CAPABILITY** (`GATE-FALSIFY-01 (d)`, 2026-09-24). `.env.local` carries `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`, so a throwaway `tsx` script with `createClient(url, serviceRoleKey)` reads any table directly — which is how `scripts/purge-users.ts` and `check-db-drift.ts` work. **Asked whether a defect had damaged live data, the answer given was "I can't check, the Supabase connector dropped" — and the query took ninety seconds once someone stopped treating an absent MCP server as an absent capability.** ⚠️ **READS only.** DDL needs the SQL editor (PostgREST cannot run it and the CLI is not linked), and a production WRITE is refused by the sandbox as a shared-resource change — both correct, and both a reason to hand over exact SQL rather than to declare the question unanswerable.
- Vercel app: `https://www.zonna.run` (production custom domain on Vercel project `zona`). The legacy `rts-training-hub` Vercel project still exists but no live traffic depends on it.
  - **`www` is the canonical host and `NEXT_PUBLIC_APP_URL` is deliberately NOT set** (GTM-SITE-01, 2026-09-10). `https://zonna.run/*` **308-redirects** (permanent) to `www`, so `www` is the only host that serves 200. ⚠️ **It was a 307 (temporary) until 2026-11-26** — `SEO-APEX-308-01`: the redirect is Vercel domain config, not repo code, so it was outside every gate here, and `redirectStatusCode` was `null`, which is Vercel's 307 default. A 307 tells Google to KEEP the apex indexed and not consolidate signals; a 308 says drop it and move them to `www`. The two redirects in `next.config.js` were already `permanent: true` — the one that was wrong was the one not in the repo. The single source of truth for the site's own URL is now the committed default `process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.zonna.run'` in the 12 metadata surfaces (canonical, og, sitemap, robots, JSON-LD).
  - **Why the env var was removed rather than corrected:** it was set to the APEX (`https://zonna.run`) while two files defaulted to `www` and ten to apex — so every canonical, the whole sitemap, robots.txt and the Article JSON-LD published a URL that redirects. An env var that overrides twelve committed defaults is invisible drift: the code said one thing, production did another, and a local build (where the var is absent) silently proved the "fix" worked while production was unchanged. Keeping the value in git makes it reviewable and makes local and production agree.
  - **If you ever re-add it, it must be `https://www.zonna.run`.** A value of `''` is worse than absent — `??` does not fall back on an empty string, and `metadataBase: new URL('')` throws at build time.
- Plan JSON lives in the Supabase `plans` table, one row per user, read by `fetchPlanForUser` → `readPlanJson` (`lib/plan.ts`, `lib/planRead.ts`; contract `docs/contracts/api/plan-fetch.md`). The legacy Gist (`DEFAULT_GIST_URL`: `https://gist.githubusercontent.com/Service-Nerd/efec07a87f65494f0e078a1ccb136100/raw/rts_plan.json`) is fetched with `cache: 'no-store'` only as a migrate-on-read source when a runner has no `plans` row

### Native shell — Capacitor

The iOS app is a Capacitor wrapper around the Vercel-hosted web app, not a standalone native build.

| Setting | Value |
|---|---|
| Bundle ID | `app.zonna.ios` |
| App name | `Zonna` (sourced from `BRAND.name`) |
| Strategy | `server.url` → loads Next.js from Vercel; native plugins layered on top |
| Config | `capacitor.config.ts` (root) |
| Native project | `ios/` (committed; build artifacts gitignored by `ios/.gitignore`) |

**Why server.url, not static export:** Next.js API routes, SSR, dynamic OG, and Supabase auth callbacks all need a running server. Same JS code ships to web and iOS.

**Common commands:**
- `npx cap sync ios` — copy web assets + plugin updates into the iOS project (run after adding/updating Capacitor plugins)
- `npx cap open ios` — open the Xcode project
- `npx cap run ios` — build and run on simulator (requires Xcode)

**Local dev against a local Next.js server:** temporarily edit `capacitor.config.ts` to set `server.url` to `http://<your-mac-ip>:3000` and `cleartext: true`, then `npm run dev` and `npx cap run ios`. Don't commit the local URL.

**Native plugins installed:**
- `@capacitor/splash-screen` — splash hold + manual hide on web mount (CapacitorBoot.tsx)
- `@capacitor/status-bar` — warm-slate background, dark text, webview below status bar
- `@capacitor/browser` — opens OAuth URLs in SFSafariViewController (Google blocks WKWebView with `disallowed_useragent`)
- `@capacitor/app` — listens for deep-link returns (`appUrlOpen` event)
- `@capacitor/push-notifications` — registers for APNs and posts the device token to `/api/push/subscribe` with `platform: 'ios'`
- `@capawesome/capacitor-apple-sign-in` — Sign in with Apple via ASAuthorizationController, returns inline (no browser hop). Bridged to Supabase via `signInWithIdToken({ provider: 'apple', token, nonce })`. Entitlement: `com.apple.developer.applesignin` in `App.entitlements`. **Don't switch to `@capacitor-community/apple-sign-in`** — it's still on Capacitor 7 and conflicts with `@capgo/capacitor-health@8.x` over `capacitor-swift-pm` (the SPM resolver fails: one wants `7.x`, the other wants `8.x`). Capawesome's plugin requires `@capacitor/core >=8` and resolves cleanly.

**Auth on native:** custom URL scheme `app.zonna.ios://auth-callback` is registered in `Info.plist`. Supabase OAuth runs with `skipBrowserRedirect: true`, the URL is opened via `Browser.open()`, and the callback is exchanged for a session in `CapacitorBoot.tsx`'s `appUrlOpen` listener. The same scheme should be reused for Strava OAuth when it's ported off `window.location.href`.

**Password reset (AUTH-RESET-01) — one-time Supabase setup (don't skip):** the forgot-password flow ("Forgot password?" on the login screen → `resetPasswordForEmail` → `app/auth/reset/page.tsx`) relies on the recovery email linking with a **`token_hash`**, not the default PKCE `?code=`. PKCE's `code_verifier` is browser-local, so a `?code=` link opened on a different device or in Safari (the iOS-native case — the email never opens in the Capacitor webview) can't be exchanged and reset silently fails. **Fix is dashboard-only:** set the *Reset Password* email template link to `{{ .SiteURL }}/auth/reset?token_hash={{ .TokenHash }}&type=recovery` and add `/auth/reset` to Auth → URL Configuration → Redirect URLs. The reset page falls back to `?code=` auto-exchange for same-device web, so web works without this — but native/cross-device needs it.

**Sign in with Apple — name handoff (don't break this):** Apple returns the user's `givenName` + `familyName` *only* on the very first authorization — privacy design — and never again on subsequent sign-ins. The login handler in `app/auth/login/page.tsx` (`signInWithApple`) captures these from the plugin response and persists them via `supabase.auth.updateUser({ data: { full_name } })` immediately after `signInWithIdToken` succeeds. The existing pre-fill in `DashboardClient.tsx:495–505` then reads `user.user_metadata.full_name` and writes first/last to `user_settings` automatically — same path Google uses. If you change the login flow, keep this `updateUser` call: skipping it leaves Profile blank forever with no way to recover the name from Apple.

**Push notifications:** fully wired end-to-end on iOS native (2026-05-09). Client registers via `@capacitor/push-notifications`, backend has `platform` column on `push_subscriptions`, `/api/push/subscribe` accepts both web (VAPID) and iOS (APNs token) shapes, iOS sends route through `lib/apnpush.ts` (uses the `apn` npm package). Apple Dev portal capability + APNs .p8 key + Xcode target capability + Vercel env vars (`APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_PRIVATE_KEY`, `APNS_TOPIC=app.zonna.ios`, `APNS_PRODUCTION`) all in place. Simulator-validated registration; TestFlight build will exercise the production APNs server (set `APNS_PRODUCTION=1` in Vercel before that build — sandbox tokens are rejected by the production server and vice versa).

**Local Capacitor plugins — `SharedStorePlugin` + `HealthObserverPlugin`:** custom Swift plugins in `ios/App/App/*.{swift,m}`. `SharedStorePlugin` bridges App-Group `UserDefaults(suiteName: "group.app.zonna.ios")` to JS so the home-screen widget can read state (race countdown, today's session). `HealthObserverPlugin` (HR-SYNC-03) registers `HKObserverQuery` + `enableBackgroundDelivery` for workouts/HR/recovery so a finished run wakes the ingest pipeline in the background — **this is what makes the run-analysis push arrive with the app closed.** Capacitor 8 does NOT auto-discover local plugins via the `CAP_PLUGIN` macro — it reads `ios/App/App/capacitor.config.json → packageClassList` and instantiates each named class via `NSClassFromString`. **Any local plugin missing from that list is silently absent** (empty widget; dead background push — pushes then only fire on manual app-open).

`npx cap sync ios` regenerates `packageClassList` by scanning installed npm packages only, so it WIPES every local plugin each run. **Never run raw `npx cap sync ios` — always `nvm use && npm run sync:ios`**, which preflights the Node version, runs the sync, then `scripts/fix-cap-config.mjs` (re-adds the local plugins), then `scripts/verify-cap-config.mjs`. The canonical plugin list lives in `scripts/local-ios-plugins.mjs` — add every new local plugin there. See `ios/App/ZonnaWidgetExtension/README.md` Step 5b.

🔴 **`nvm use` IS PART OF THE COMMAND, AND THE REASON IS A THREE-MONTH SILENT STALENESS** (`CAP-SYNC-NODE-FATAL-01`, 2026-11-05). `@capacitor/cli@8` declares `engines.node >= 22`; this Mac's default shell Node is v20, so the sync ended at `[fatal] The Capacitor CLI requires NodeJS >=22.0.0`. Nothing was wiped — the `&&` chain aborts — but **the command that keeps the generated config correct silently does not run**, and that config is gitignored, so there is no diff, no warning, and nothing in git to compare against. Measured: untouched since 2026-08-06, missing `www.zonna.run` from `server.allowNavigation` (the ONBOARD-EXIT-01 fix) and missing `FilesystemPlugin` and `SharePlugin` from `packageClassList`, so the native share path could not register. Now pinned in **`.nvmrc`**, enforced by `scripts/preflight-node.mjs`, which reads the required range **from the installed CLI** rather than hardcoding it and which also fails if the pin has gone stale against that range.

⚠️ **`verify-cap-config.mjs` WAS GREEN THROUGHOUT, AND WAS NOT WRONG** (`CAP-CONFIG-DRIFT-GATE-01`). Its POPULATION was `LOCAL_IOS_PLUGINS` — two names — so eight npm classes and every config field were outside what it could see; "the checker's population excludes the cases at risk", in the native toolchain. Three arms now: local plugins present · **every field matches `capacitor.config.ts`, both directions** · **exactly one class per installed npm plugin** plus the locals, no extras. Arms 2–3 call the CLI's own `loadConfig` / `getIOSPlugins` / `findPluginClasses`, so it asks *"is this file what a sync would produce right now?"* and holds no second copy of the derivation. ⚠️ **An arm that cannot be evaluated exits 1 — unverified is never a pass.** 16 falsification cases in `scripts/verify-cap-config.test.sh` (`npm run test:cap-config`) mutate a scratch copy and assert **which arm** fires; ⚠️ **it is in `verify:ci` but it SKIPS in CI and that is not a gate** — the file it mutates is gitignored and so absent from a fresh checkout, which means the 16 cases only ever run on a machine that has synced. Its real home is `npm run verify` before a push. the real file is gitignored, so `git checkout` cannot undo a mutation of it and `CAP_CONFIG_PATH` exists for that reason. 🔴 **Two of those cases exist because code review found the first cut would have BLOCKED EVERY iOS BUILD.** The CLI's `loadConfig()` reads `process.cwd()`, Xcode runs a build phase with cwd = `ios/App` (no `capacitor.config.ts` there), so it returned `{}` — and an empty config is not an error to it: arm 2 reported all 7 real fields as drift and arm 3 computed **"0 installed npm plugins"** and flagged all ten real classes as UNEXPECTED, with a fix instruction that could not work. ⚠️ **Absence written as a value, in the gate built to catch exactly that.** Fixed in the SCRIPT (`process.chdir(ROOT)` plus a refusal if the CLI resolves a different project root) rather than in the wrapper, because the wrapper is one caller of four. ⚠️ **The original verification ran from the repo root; Xcode does not** — a stripped environment is not the same thing as the right working directory. ✅ Wired as the **first Xcode build phase on the App target, before Compile Sources** (`scripts/xcode-verify-cap-config.sh`) — 🔴 **the only place it can bind, because a gitignored file is invisible to every commit hook and every CI job and an Xcode build is the only way a stale config reaches a device.** The phase resolves `node` itself (Xcode strips the environment and never sources nvm) and fails the build rather than passing unverified if it cannot.

> **Regression history (2026-08):** `HealthObserverPlugin` was never added to `fix-cap-config.mjs`'s re-add list (it only knew `SharedStorePlugin`), so every sync silently dropped it → background run-analysis push died → pushes only fired on app-open. Fixed by the single-source `local-ios-plugins.mjs` + verify gate above.

**Native plugins still to add (see backlog):** none outstanding.

🔴 **This section listed `@revenuecat/purchases-capacitor` as "still to add" until 2026-09-24, and it had been INSTALLED AND WIRED for some time** — `^13.1.1` in `package.json`, imported by `app/dashboard/UpgradeScreen.tsx` (`Purchases.logIn`, `getOfferings`, `purchasePackage`), and present in the iOS plugin list. The line mattered: it read as *"the RevenueCat payment path is not live yet"* when real purchase events could reach `/api/webhooks/revenuecat`, which is exactly the judgement someone makes when deciding how urgent a webhook defect is. Found while assessing the blast radius of `SUBS-ORDERING-REVENUECAT-01`. **A doc that understates what is live is more dangerous than one that is merely out of date.**

---

## Design System — Warm Slate (ADR-007)

Single light theme. No dark mode (ADR-008).

| Token | Value | Usage |
|---|---|---|
| `--bg` | `#F3F0EB` | Primary background — warm off-white |
| `--bg-soft` | `#EDE9E1` | Input fields, inset areas |
| `--card` | `#FFFFFF` | Card surfaces |
| `--ink` | `#1A1A1A` | Primary text |
| `--ink-2` | `#3D3A36` | Secondary text |
| `--mute` | `#6D6963` | Muted / supporting text — darkened from `#8A857D` by `A11Y-CONTRAST-01`; this row said the old value until 2026-10-14 |
| `--moss` | `#6B8E6B` | Primary accent — CTA, active states |
| `--warn` | `#B8853A` | Coaching, warnings |
| `--danger` | `#B84545` | Errors only — never in training UI |
| `--line` | `rgba(26,26,26,0.08)` | Standard borders |

**Font:** Inter only — `var(--font-ui)` and `var(--font-brand)` both resolve to Inter. Space Grotesk retired (ADR-007).

**Font tokens:** `var(--font-ui)` and `var(--font-brand)` are the only two font tokens. `--font-display` is NOT a token.

**Legacy aliases:** All System B token names (`--accent`, `--teal`, `--amber`, `--text-primary`, `--card-bg`, `--border-col`, `--session-easy`, etc.) alias to Warm Slate tokens in `globals.css`. Components using old names continue to work — four files reverted to legacy aliases by linter post-Phase 3 merge; aliases intentionally retained until those files are updated.

**BANNED:**
- `#D4501A` (ember orange)
- `#f5f2ee` (warm beige)
- `#0B132B` (navy) — retired with System B
- `#5BC0BE` (teal) — replaced by `--moss`
- DM Mono, DM Sans, Space Grotesk
- Hardcoded colour values anywhere in components
- Hardcoded font family strings — use `var(--font-ui)` / `var(--font-brand)` only

All colour MUST come from CSS custom properties in `globals.css`. Nothing hardcoded in component files.

### Session Type Colour Map (Warm Slate values)

> **Resolve every session accent through `getSessionColor(session)`** and pass the whole session. A long run carries `type: 'easy'` (so §52/§9 ratio rules treat it as aerobic volume), so `SESSION_COLORS[session.type]` cannot produce `--s-long` — it was declared here, in `globals.css` and in `ui-patterns.md` and was **unreachable for every engine-generated plan** until 2026-09-12 (PLAN-LONGRUN-COLOUR-01). Guarded by `lib/sessionColourReach.test.ts`.

| Type | Token | Hex |
|---|---|---|
| easy | `--s-easy` | `#3D6FB0` |
| long | `--s-long` | `#5E4FB0` | ← resolved by `isLongRun(session)`, **not** by `session.type` |
| quality/tempo | `--s-quality` | `#B8853A` |
| intervals | `--s-inter` | `#D4705A` | ← a coral, distinct from `--danger` (6t-f, 2026-10-22); VO2 sessions reach it by catalogue row, since the engine types them `quality` |
| race | `--s-race` | `#C86A2A` | ← also the **5K time trial** (`type: 'hard'`): a maximal *continuous* effort, not reps (SESSION-COLOUR-TT-01) |
| recovery | `--s-recov` | `#4E8068` |
| strength | `--s-strength` | `#5A6578` |
| cross-train | `--s-cross` | `#3D8A88` |
| rest | — | No accent |

---

## UI Principles

> ⚖️ **The restraint rules are owned by `docs/canonical/ux-principles.md` § Screen Design Principles** (Design Board, ADR-023; transferred from `brand.md` 2026-09-22). **Read them there.** The summary below is a pointer, not the rule — and it is deliberately short, because the long version living here in parallel is what caused the defect noted below.
>
> 🔴 **This section previously stated "No popups — all interactions navigate to full screens" with no exception, while `brand.md` and `ux-principles.md` both carried "modal overlays only for destructive confirmations (delete, disconnect); never for information."** Read alone, `CLAUDE.md` banned modals outright. That divergence is why ownership was consolidated.

- One job per screen · no dashboards, no noise
- Calm guidance, not alerts — the user decides when to act
- Restraint = progress — whitespace, brevity and silence are features; **empty means calm, not broken**
- **No popups** — all interactions navigate to full screens. **Modals only for destructive confirmations (delete, disconnect), never for information**
- Back arrow always top-left
- Slide-up sheets: mirrored nav bar at bottom, not top
- **No red in the training UI** — amber for warnings, coral for high intensity; `--danger` for form/error states only
- Single light theme — no dark mode, no theme toggle
- **AI provenance is visible** — model-generated content carries the `<AIMark />` glyph (sparkle + accent dot). Working state pulses while AI is in flight; replaces spinners. Apply only to actual model output; never to rule-engine, hand-authored copy, or Strava data. See `ui-patterns.md` § AIMark.

**Reference aesthetic: Runna + Planzy** — bold metric hierarchy, warm athletic cards, left-accent session type indicators, week-strip navigation, clean session rows. See `docs/canonical/ui-patterns.md` before building any new screen.

**Before building any screen or component**: read `docs/canonical/screen-architecture.md` first — it defines the single job of each screen and what belongs where. Then read `docs/canonical/ui-patterns.md`. Use the prompt template at the bottom of that file. Trigger the `frontend-design` skill for all UI work.

### Active scope (Phases 1–3 shipped)

| Screen | Status |
|---|---|
| Today | Active |
| Session Detail | Active |
| Plan | Active |
| Coach | Active (paid/trial only) |
| Me / Profile | Active |
| Generate Plan wizard | Active |
| Upgrade | Active |
| Login | Active |
| Strava | **Admin-only via URL** — nav entry removed |
| Calendar | **Retired** — `CalendarOverlay.old.tsx` |
| Welcome screen | **Retired** — trigger commented out |
| Smoke tracker | **Removed** from all UI surfaces. 🔴 **THIS LINE WAS FALSE FROM PHASE 1 UNTIL 2026-10-01** (`SMOKE-PLUMBING-01`): `SmokeToggle` went for having zero call sites, and a SELECT of `smoke_tracker_enabled, quit_date` on **every dashboard load**, a date computation, **three** dead props across two screens, a dead WRITE path (`onSmokeTrackerChange`, never called in `MeScreen`'s body) and an **unreachable** `activeSection === 'quit'` branch all survived for months. ⚠️ **`quitDays` had a consumer that LOOKED live** — `MeScreen` really did render `<QuitTab quitDays={quitDays}>`, behind a branch nothing could reach, so a grep for *"is it used?"* answered **yes**. **An unreachable consumer reads exactly like a consumer.** Held now by `lib/ui/smokeTrackerGone.test.ts`. ✅ **`QuitTab.tsx` IS GONE (`QUIT-TAB-DEAD-01`, 2026-10-01)** — with its `/copy-preview` `<Case>` and **a dead `import QuitTab` in `DashboardClient` that nothing had noticed.** 📐 **Deleting 75 unreachable lines touched SEVEN registers**, which is the measure of how alive a dead component looks; three of their arms went red on their own. 🔻 **The two `user_settings` columns are still here, deliberately** — the SQL is ready and NOT run (irreversible, nothing reads them). `tableColumns.ts` must not be edited first: its job is to say what the table ACTUALLY has. |

---

## Critical Rules & Known Gotchas

### Theme system (ADR-008)
- **Single light theme. Dark mode removed.**
- No `data-theme` attribute setting anywhere
- `applyTheme()` no longer exists: 0 references under `app/ lib/ components/` (2026-11-21). Do not reintroduce it
- `rts_theme` localStorage key deprecated and ignored
- `[data-theme="dark"]` no longer exists in globals.css

### TypeScript
- `[...seen]` spread on `Set<string>` fails
- Use `Array.from(seen)` instead

### sed replacements
- Values containing `#` wrapped in double quotes get corrupted
- Always verify output after bulk replacements

### Data Sources — System of Record (ADR-011, amended 2026-06-24)

- **HealthKit is the SOR for all run-derived data on iOS.** Strava is an optional supplement, only when connected, and only as a patch onto an existing HealthKit row via `tryEnrichHealthKitRow`. If no matching HK row exists, the Strava activity is **discarded** — never stored. **Never insert a Strava-canonical row into `strava_activities`.**
- **`strava_activities` is the source-agnostic activity log** (table name is a v1 misnomer — read it as "the run log"). The `source` column (`'apple_health' | 'strava' | 'manual'`) is provenance, not authority. Never filter queries by source without explicit justification.
- **No paid feature requires Strava.** Strava API approval is pending; the product must function fully without it.
- **iOS onboarding CTAs**: HealthKit only on day one. Strava CTA appears as a secondary supplement option *only* after API approval lands and only after HK is connected.
- **SOR by data type**: run sessions → activity log (HK primary); recovery (RHR/HRV/sleep) → `health_daily_samples` (HealthKit only); RPE/fatigue → `session_completions` (user input, never overridden by device data). Full table in ADR-011 §3.
- **HealthKit permissions**: every requested permission must have an active query. (DS-01 removed the unqueried `distance` permission + DS-02 added `calories`, both 2026-05-30 — the earlier defect/gap is resolved.)
- **`@capgo/capacitor-health` does NOT support**: GPS routes, cadence, stride, power, VO2max, **menstrual / cycle / reproductive-health data** (its `HealthDataType` union has no such type — verified v8.4.8, 2026-06-22; this is why ENGINE-03a/CA-05 are blocked). Don't promise features that need these without a custom Swift bridge / plugin fork.
- **The hard consequence (be honest about it)**: iPhone-only runners (no Apple Watch, no chest strap that writes to HealthKit) get no HR-based coaching, even with Strava connected — because Strava's Apple Health write does not include the HR stream. Apple controls what Strava writes. The product trade is paid for by these users in HR-less plans. See ADR-011 §5.
- **Single ingestion gateway**: writes to `strava_activities` are only allowed via `/api/health/ingest` (insert) or `lib/supabase/healthkitConsolidate.ts` (patch). Any new code that calls `.insert(...)` or `.upsert(...)` on `strava_activities` outside these paths is a doctrine violation (INV-DATA-008).
- **Auto-link WITHOUT opening the app (STRAVA-WEBHOOK-OBS-01, 2026-09-13; amended STRAVA-WEBHOOK-SOR-01, 2026-11-21).** HealthKit is the SOR. The HealthKit no-app path (`HealthObserverPlugin` → `syncOnAppOpen`) fires only **foreground or warm-background**; a **fully-killed app cannot background-ingest** (`HealthObserverPlugin.swift:24`), so that run links on the next app open. 🔴 **The Strava webhook no longer covers that gap, by the founder's ruling (*"Apple health is sor for run data"*):** it only **patches** an existing HealthKit row (`tryEnrichHealthKitRow`). An activity with no matching HealthKit row is **discarded** (`strava_activity_discarded` ops event), and a Strava delete never removes a HealthKit row (`lib/strava/stravaSor.ts`). `link-activity` follows the same rule. The pre-commit allowlist and the `stravaSor.test.ts` tree sweep forbid any other `strava_activities` writer. Pull-to-refresh on Today and app-open both run `syncOnAppOpen`, the catch-all.

### Account Deletion — the schema owns it, not the route (DB-USER-PURGE-01)

- **`/api/delete-account` names NO table, deliberately.** Every user-scoped table carries an `ON DELETE CASCADE` FK to `auth.users`, so `auth.admin.deleteUser(uid)` **is** the deletion. If you find yourself adding a `.delete()` to that route, the constraint is missing — add it in a migration instead.
- 🔴 **Why: the route deleted THREE tables of twenty-four and the public schema had exactly ONE foreign key of any kind, none to `auth.users`.** 21 tables of run history, health samples, analyses, plans and APNs tokens survived every deletion, keyed to an id that no longer resolved. ⚠️ **Three places documented it as deleting everything** — the route's own `supersedeCoverage.test.ts` exemption, the Me screen, and `app/privacy/page.tsx`'s GDPR Art.17 erasure promise. **Measured 0 orphans first**, so it was latent, never realised.
- **A delete list in application code is a promise; a foreign key is a mechanism.** Same class as `WEEK_KEYED_TABLES` shipping wrong on its first write. A stranded row is invisible — it looks exactly like no row.
- **Two argued `SET NULL`s, not cascades**: `ops_events` (keeps the AI spend ledger `/api/ops/ai-spend` reads, anonymised — deleting it would silently rewrite what we spent) and `charity_codes.claimed_by` (the code belongs to the **batch**; it is released back to the pool, never deleted).
- **Two stores no FK can reach** are cleared by the `on_auth_user_deleted` trigger: `ai_rate_limits` (keyed `ai:<surface>:<uuid>` in TEXT) and `waitlist` (email-keyed). 🔴 **`charity_codes.claimed_at` was a THIRD until 2026-09-24 and is deliberately no longer cleared** (`CHARITY-CLAIM-RELEASE-01`, founder decision: *"if a user deletes their account, no, they don't get the seat back"*). Clearing it reversed `GTM-CHARITY-07`, which three days earlier had moved the redeem gate onto `claimed_at` **precisely because it survives deletion** — so the trigger reopened redeem → delete → re-redeem, and a batch's count silently refilled. **A seat is spent when it was claimed, not while the claimant still exists.** The FK still nulls `claimed_by`, which is what carries the identity; the surviving timestamps are the batch's record of its own capacity, not personal data.
- **New user-scoped table? `npm run check:db` fails until it is declared in `lib/supabase/userDataSurfaces.ts` AND wired.** ✅ **Both halves live since 2026-09-23** — `user_fk_delete_rules()` compares each declared `mode` against the LIVE `ON DELETE` rule, falsified by declaring `ops_events` as cascade against its real SET NULL. Discovery is schema-driven in both directions. ⚠️ **A new VIEW exposing `user_id` also fails until declared in `DERIVED_VIEWS`** — `information_schema.columns` cannot tell a view from a table, and of the two possible errors only "declare this harmless view" is safe to get wrong.
- **Purging test data: `npm run purge:users -- --test-only`** (dry-run default, admin-safe, re-counts every user-keyed table from the LIVE SCHEMA after deleting — `deleteUser()` returning ok is what the old route believed too). ⚠️ **`--test-only` deliberately does NOT match `@demo.com`**: it swept up `zonna.demo@demo.com`, which holds more coaching history than any real account. Delete that one with `--ids` and intent.

### New tables need explicit grants (MIGRATION-GRANTS-01, from 2026-10-30)
- Supabase stops auto-granting Data API access to **new** `public` tables on 2026-10-30. Existing tables keep theirs.
- **A migration that creates a table grants it in the same file**, at least to `authenticated` and `service_role` (`grant select, insert, update, delete on public.<t> to authenticated;` and the same to `service_role`). `anon` only if the table is read signed-out. RLS still governs rows.
- Without it supabase-js returns `permission denied` as an error **object**, which most call sites here do not read, so a new feature looks empty rather than broken.
- Enforced by `lib/supabase/migrationGrants.test.ts` for every migration dated `20261030` or later. Before this, 0 of 28 table-creating migrations carried a GRANT.

### Strava OAuth
- Multi-line curl in Mac Terminal consistently fails
- Use Hoppscotch (hoppscotch.io)
- POST to `https://www.strava.com/oauth/token`
- Body as `application/x-www-form-urlencoded`
- Auth code expires in ~5 minutes and is single-use
- Strava client ID: 219980

### Pre-commit Hook
- Blocks hardcoded hex values in `app/` and `components/` files
- `globals.css` is excluded at file selection stage (fixed 2026-04-23)
- Blocks `setProperty()` calls in `app/` and `components/`
- Blocks DM Mono, DM Sans, Bebas Neue font references
- Blocks ember orange and warm beige values
- **Also blocks a palette colour written as `rgba()`** — the hex rule had a hole the width of a colour channel, and one of the 26 live instances was `rgba(91,192,190)` = the retired System-B teal this same hook blocks in hex form. Pure black and pure white at alpha are **scrims** and pass deliberately: there is no token for a scrim and there should not be one
- 🔴 **A COLOUR INSIDE A COMMENT IS PROSE AND PASSES** (`HOOK-RGBA-COMMENTS-01`, 2026-10-01). Both colour checks grepped the whole file, so a comment *recording a measured value* was blocked as a hardcoded one — and this repo has recorded **four** times that a guard firing on ordinary work gets switched off, which it also records as equivalent to having no guard. One shared `strip_comments` blanks comment text while **preserving line numbers**. ⚠️ **The item named only `rgba`; the hex check had the identical hole**, and the hook's own OG exemption calls a hex in a trailing comment *"the reviewable form"* — so it was blocking a practice the same hook elsewhere endorses
- ✅ **It has tests now, and it had none.** `.githooks/pre-commit.test.sh` runs the **real hook** against scratch git repos rather than a copy of its regexes — **45 cases**, both directions, including the traps: *code after a comment on the same line still blocks*, *a hex inside a STRING is code, not prose*, and *a coaching-round write-up that merely MENTIONS `REVIEW PENDING` mid-line is not a stub* (the marker is anchored to line start, the same pattern `audit-docs.sh` uses, so the two cannot disagree about what a stub is). 🔴 **The newest rule exists because a NOTE was not enough: `npm run scorecard` composes `review:coaching` and so writes a `**REVIEW PENDING**` round stub on every run, and I staged one TWICE IN ONE SESSION with a plain `git add -A` — the second time in the very commit that added an untracked-stub note to `audit-docs.sh`.** A note you must read before committing is not a guard against committing. Wired into `npm run verify` as **`test:githooks`**, because a check that depends on remembering is a check that does not run
- **Also blocks a hardcoded COACH NAME** across `lib/ app/ components/ packages/` (`BRAND-COACHNAME-HARDCODED-01`). Only `lib/brand.ts`'s own `const COACH_NAME` line is exempt — **scoped to that file**, because matched on the line alone a duplicate declaration elsewhere passed, which is the hardcode the guard exists to stop. `lib/coachNameSwept.test.ts` is the TREE half, since a staged-file guard cannot see a file nobody touched: widening the population revealed **eight committed literals**, including three push titles and two lock-screen push bodies. ⚠️ **The sweep READS the hook’s exemption rather than holding a copy** — the two had already drifted (`export const COACH_NAME = …` passed the hook and failed the sweep, so a legal edit to the one exempt site commits cleanly then turns `verify` red), and an unreadable exemption REFUSES rather than passing.
- 🔴 **`strip-comments.py` FOUND BLOCK COMMENTS FILE-WIDE BEFORE LINE COMMENTS, so a `/*` inside a `//` comment opened a block that ran to the next `*/`** — measured **405 lines across 11 files blanked, including a 231-line contiguous window in `app/api/generate-plan/route.ts`**. Every guard reading through it had that window as a blind spot, and *a "0 hits" claim made through a broken reader is a claim about what the reader could see*. One ordered pass now; the tree sweep is still `CLEAN — 378 files, 6 rules, 0 hits`, which is now a fact rather than an artefact. ✅ **AND IT HAD NO TEST, WHICH IS HOW IT CARRIED THE BLIND SPOT: restoring the broken version left the colour sweep, the commit-hook suite, the colour-sweep suite and `coachNameSwept` ALL GREEN** — four suites, each asserting what the tree CONTAINS, and the tree contains nothing. `scripts/lib/strip-comments.test.py` — **19 cases**, in `test:githooks`, with the reader injectable (`STRIP_COMMENTS_PATH`) so it is falsified against the real previous versions: **4 red on the two-pass, 2 on the one after it.** ⚠️ **That second one is the scan being per-FILE rather than per-LINE:** an apostrophe in JSX text (`Kit's pace`) opened a quote that never closed, suppressing the `/*` after it — `HOOK-RGBA-COMMENTS-01` again, from the other side. An unterminated `'` or `"` is a syntax error, so the line is re-scanned with THAT ONE OPENER ignored, by index. 🔻 **IT HAS TWO BLIND SPOTS, BOTH ASSERTED AS CASES RATHER THAN REMEMBERED, AND BOTH FIXES WERE TRIED AND REVERTED ON THE MEASUREMENT** (2026-11-13). **(1)** quote state is line-scoped, so a multi-line template's CONTINUATION lines read as code and a `/*` in one (a path like `lib/plan/*` in a prompt) opens a block that blanks the rest of the file. Carrying the state is WORSE: a backtick inside a regex character class opens a template that never existed, and **147 lines across 8 files came out as code that are plainly comments, 62 of them one JSDoc block** — `HOOK-RGBA-COMMENTS-01`, against a false negative with no live instance. **(2)** a regex ending in `//` reads as a line comment, cutting **184 lines across 158 tracked files** by my own scan (a reviewer's heuristic gave 182/156), **28 of them in 25 files inside the colour sweep's own population**, which does not exclude tests. Lexing regexes needs a parser, not a heuristic: the attempt missed a regex starting a line, read a TS non-null `x! / y` as a regex opener, and **74 genuine comment lines across 161 files came out as code**. 🔑 **A false BLANK is the better trade than a guard that fires on prose, and the suite states both limits so a future fix is a deliberate change rather than a surprise.** ⚠️ **Not by character** — disabling `'` for the whole line reinterprets earlier, correctly-closed strings, which blanked live code in four places; backticks are left alone because a template literal genuinely spans lines.
- ⚠️ **IT READS STAGED FILES ONLY, AND THAT IS NOT A BUG — IT IS THE SHAPE OF EVERY COMMIT-TIME CHECK.** A guard scoped to the diff cannot see the tree. Measured 2026-10-01: the one live hardcoded hex in the whole app was **`var(--bg, #111)`** in the dashboard layout — a dark-mode fallback that survived ADR-008 and would have painted the dashboard **near-black** — alive purely because nothing had touched that file for months. ✅ **A TREE-WIDE COLOUR SWEEP IS A DIFFERENT CHECK AND IT IS WRITTEN NOW** — `npm run sweep:colours`, in `verify:ci` (`GUARD-TREE-SWEEP-01`, 2026-11-08). `scripts/lib/colour-guards.sh` is the **single owner** of every colour regex, the OG exemption and the comment stripper; the hook and the sweep both source it, so the sweep can never enforce a looser rule than the commit guard. 📐 **The tree is CLEAN: 375 files, 6 rules, 0 hits** — this bought a ratchet, not a fix. ✅ **`scripts/sweep-colours.test.sh` — 23 cases**, both directions, run by `test:githooks`; it asserts the POPULATION as well as the rules (a hex under `lib/` is out of scope) and **refuses an empty population**, because `CLEAN — 0 files` was the first cut's answer to selecting nothing. ⚠️ **It strips comments, and must:** searching for the hardcoded colour finds the COMMENT ABOUT the hardcoded colour, which is `HOOK-RGBA-COMMENTS-01` exactly. 🔴 **And it found the hook's own suite half-hollow:** `.githooks/pre-commit.test.sh` read the EXIT CODE only, so a hook crippled to die on every input scored **5 of 11 passing** — all five expect `block`, and `exit 1` scores the same 5. Three arms now assert the hook NAMES ITS RULE.

### Claude Code Hooks (`.claude/settings.json`, committed)
Hooks are versioned in `.claude/settings.json` (project behaviour, git-tracked) — **not** `settings.local.json` (machine-local permission grants, gitignored). Scripts live in `.claude/hooks/`.
- **PreToolUse coaching guard** (`coaching-guard.py`): fires on `Edit|Write|MultiEdit|NotebookEdit` **and on `Bash`** against any **coaching-doctrine file** (`CoachingPrinciples.md`, `session-catalogue.md`, `zone-rules.md`, `coaching-rules.md`, `generationConfig.ts`, `planSignatures.ts`, `sessionFormat.ts`, **`sessionCatalogueData.ts`**, and since 2026-10-16 the strength engine's **`StrengthPrinciples.md`**, **`packages/strength/config.ts`** and **`packages/strength/catalogue.ts`**) and requires a `/coaching-board` review or a stated exemption before the edit proceeds (ADR-017, INV-COACH-001). Advisory by default; flip `HARD_BLOCK = True` in the script to deny outright. Deliberately does **not** match `ruleEngine.ts` / `lib/coaching/*` — those carry ordinary bug fixes, and a hook that fires on every one of them gets disabled, which is the same as having no hook. **Bash coverage added 2026-09-13, and the gap it closed is worth stating:** for a year this hook matched only the dedicated file tools, so every doctrine edit made through Bash — `sed -i`, a `python3 - <<'PY'` heredoc, `cat > file` — passed with no guard, no prompt and no trace. The claim above that convening is automatic was **false for that path**, which is the path a session told to prefer Bash for file edits uses for everything. For Bash the guard reads `command`, not `file_path`, and a doctrine path in the command is necessary but **not sufficient**: the command must also carry a write signal (redirect *target*, `sed -i`, `tee`, `cp`/`mv` destination, or an interpreter plus a write-mode token). Reads win ties on purpose — `sed -n '1,40p'` and `grep` on a doctrine file are dozens-of-times-a-session operations, and a guard that fires on those gets switched off, which this repo has already recorded as equivalent to having no guard. Tests: `python3 .claude/hooks/coaching-guard.test.py` — 60 cases, both directions, including `grep DOC > /tmp/out` (reads doctrine, writes elsewhere → silent) and `cp DOC /tmp/backup` (copies FROM → silent).
- **UserPromptSubmit build trigger** (`build-trigger.py`): loads the `build` skill when a prompt asks for a build. **The only hook that fires before a decision** — every other one is reactive (edit-time guards, commit-time record checks), which is why analysis never had a home. ⚠️ **Noise is the whole design problem here:** matching the word "build" would fire on *"the build is green"*, *"build-log"* and *"rebuild"*, and a hook that fires on ordinary conversation gets switched off (NOISE-GATE-01, recorded twice). It matches **intent phrases** and carries a negative list checked first. Tests: `python3 .claude/hooks/build-trigger.test.py` — **29 cases**, including every build-adjacent phrase the founder actually used in the session that created it.
- **PreToolUse design guard** (`design-guard.py`): the Design Board's equivalent of the coaching guard (ADR-023). Fires on `Edit|Write|MultiEdit|NotebookEdit` **and `Bash`** against `ui-patterns.md`, `ux-principles.md`, `screen-architecture.md`, `design-rulings.md` and `app/globals.css`, **and on a `Write` of any new `.tsx` under `components/` or `app/`** — there is no pattern for a surface that does not exist yet, so one is being authored whether or not anyone says so. Tests, fixtures and stories are excluded; an **Edit** to an existing component is the soft trigger and deliberately does not fire. ⚠️ **Both this guard and `coaching-guard.py` had a substring-bias defect, found within ten minutes of this one shipping and fixed in the same commit:** rules 2 and 4 grepped the **whole command** for a watched path, so writing `design-guard.test.py` — whose case table lists `CoachingPrinciples.md` as a must-NOT-fire path — tripped the coaching guard. Both now **strip heredoc bodies destined for another file** and **resolve the interpreter's actual write target** (`open(p,'w')` including one hop through a variable) instead of grepping, falling back to the old behaviour only when the target is unresolvable. Third time this repo had recorded the class when that was written; **three more landed on 2026-10-01 alone** (a test filter whose `/Sheet\.tsx$/` excluded three real call sites because their filenames END in "Sheet.tsx"; an ownership arm matching its own comment; a prop reader stopping at the `>` in `=>`). **Bound the region, never grep the file** — and when the thing being matched is a NAME, anchor it. Tests: `python3 .claude/hooks/design-guard.test.py` — 72 cases, both directions.
- **PreToolUse safety guard** (`guard-bash.py`): blocks unrecoverable Bash before it runs — `git reset --hard`, `git clean -f`, force-push (allows `--force-with-lease`), `git stash drop/clear`, and `rm -rf` against root/home/repo-root/bare-wildcard. Everyday `rm -rf node_modules|.next|/tmp/*` passes. Edit the `RULES` list to tune. 🔴 **Also refuses an UNQUOTED heredoc (`<<PY`, `<<EOF`) whose body holds a backtick** (2026-10-17): the shell runs every backtick span as a command before the program reads it, and a `python3 - <<PY` writing markdown stripped every inline code name out of seven docs while reporting success. Quote the delimiter (`<<'PY'`) and pass values as arguments. `$VAR`-only and escaped-backtick heredocs pass, and heredocs are walked in order so `<<PY` written as text inside a quoted body is not an opener (its first cut blocked its own CLAUDE.md entry). Tests: `python3 .claude/hooks/guard-bash.test.py` — 35 cases.
- **SessionStart context** (`session-start.sh`): injects date + recent commits + uncommitted count, and flags Supabase migration files not recorded in `.claude/state/applied-migrations.txt`. **After applying a new migration, append its basename to that ledger** or every session will warn. This exists to catch the silent-unapplied-migration outage class (avg_temp_c, calories_kcal). Also flags **uncommitted coaching-doctrine changes** — the same failure class as an unapplied migration: live but never reviewed.
- **PostToolUse move-impact-check** (`move-impact-check.py`): on a commit whose diff is **move-shaped**, asks what the code moved AWAY from. 🔴 **The founder set the standard on 2026-09-11 — *"every change is regression-tested for upstream AND downstream impact BEFORE the commit"* — and the memory of it records *"he should not have had to ask."* On 2026-09-28 he had to ask again**, about `ME-DOORS-01`, and the four-word question found **five silent defects already committed under 3,872 green tests, a green production build and a clean docs audit**. ⚠️ **None were in code the commit edited.** The worst: a control shipped the previous day did `getElementById(ANCHOR)?.scrollIntoView(…)`, its target moved behind a conditional render, `getElementById` returned **null**, the optional chain swallowed it, and the chevron did nothing — no error, no log; its own test asserts the chevron RENDERS and nothing asserted it GOES anywhere. ⚠️ **THE RULE ALREADY EXISTED IN TWO PLACES AND HELD IN NEITHER** — `/build` § steps 4–5 and a feedback memory, both framed as DATA FLOW (*"where is this output consumed"*, *"what breaks if the shape changes"*). **A move has no output and changes no shape, so the honest answer to both is "none" and the questions were the wrong ones.** `/build` § 5b now carries the six move-specific asks and this hook fires them. **Detection is the SIGNATURE, not the intent:** a reachable file under `app/`/`components/` that both lost ≥40 lines and gained ≥40, or a big deletion beside a new sibling. **Measured over 33 non-docs commits: 5 fire, ALL genuine relocations, 0 false positives** — and it fires on `b35f1221`, the commit that shipped the five, which is how it was falsified. Tests: `python3 .claude/hooks/move-impact-check.test.py` — 14 cases, both directions.
- **PostToolUse fix-test-check** (`fix-test-check.py`): on a `fix:`-subject commit that changed source but no test file, prompts for a regression test. This app's bugs are silent rather than crashing, so a test that fails-before/passes-after is the only durable defence — there's no symptom to notice next time. Advisory; exempts docs/migrations/tooling/native, and accepts "not unit-testable, here's what I verified instead". Pairs with the `zona-debug` skill's exit criteria.
- **PostToolUse backlog-touch** (`backlog-touch.py`): on every `git commit`, greps the commit's **changed file paths** against file references in `backlog.md` and flags open entries that name them. Exists because the `/ship` check only catches items you *set out* to close — PUSH-UNITS-01 was fixed incidentally by the ADR-015 Phase-2 sweep and then sat open for weeks. A touched file is a prompt to check, **not** proof the item shipped. Parses all **three** item formats (status bullets, LATER table rows, unscheduled bullets) — a bullet-only grep misses ~40% of open items, which is how CA-08 once looked like it had dropped out. Tests: `python3 .claude/hooks/backlog-touch.test.py`.
- **PostToolUse ship-record-check** (`ship-record-check.py`): on a `feat(`/`fix(` commit that changed source, checks the item named in the commit's **scope** actually gained a **feature-registry row** and a **build-log entry** — the `/ship` move, which is the step that gets skipped because by the time it comes round the code is finished. **Measured 2026-09-11: the same manual audit ran three times in one day and found a gap every time**, and a fourth pass by this hook found three more the manual ones had missed — because a manual audit is scoped to the items you remember working on, and this reads git history. ⚠️ **It checks STRUCTURE, not presence:** the ID must be in a registry row's FIRST CELL and in a build-log `##` heading (the `/ship` template's own format). A plain grep called GTM-CHARITY-02 covered because its ID appeared inside *another feature's* row. ⚠️ **It reads the subject's scope, never the body** — the first cut scanned the whole message and fired on a commit that FILED a new open item, demanding a registry row for something deliberately left open; a hook that cries wolf gets disabled, which is the same as having no hook. Tuned against all 48 of that day's ship commits: **0 false positives.** Tests: `python3 .claude/hooks/ship-record-check.test.py`.
- **`./scripts/audit-docs.sh`** — **"are all the documents up to date?", answered mechanically.** Asked three times on 2026-09-17; each time the answer was yes and each time something was stale, because the audit ran from memory and was scoped to what the assistant remembered working on. This reads git. Checks ship scopes → feature-registry row + build-log entry, invariants code↔`plan-invariants.md` in both directions, **changed API routes ↔ `docs/contracts/`**, and that the three state blocks name the last SHIP. ⚠️ **The contracts check exists because it was the category nobody looked at:** registry, build-log, backlog, roadmap, invariants and state blocks were each audited twice that day and were clean, `docs/contracts/` was never on the list, and two contracts had gone stale against the same day's ships. **An audit is only ever as wide as its list.** Counts "touched" as committed-today OR uncommitted, so it does not flag a contract you are editing right now.
  - ✅ **TWO ARMS ADDED 2026-11-08.** **(1)** `contracted()` is **structural** — the route path must appear in an H1/H2 heading or a `**Route:**` line, not merely somewhere in `docs/contracts/api/` (`AUDIT-CONTRACT-MENTION-01`). 🔴 **The item named a prose MENTION and there was a second, worse shape: `grep -F` is a substring match, so a route whose path is a PREFIX of a longer route's path was always "contracted"** — `/api/og` was satisfied by `og-session-complete-card.md`'s own H1. Debt **11 → 13 of 71**; the increase is the DEFINITION changing, and `CONTRACT-BACKFILL-01` says so beside its number. **(2)** the `_reg` parse must **prove it read every row** (`DOC-AUDIT-REG-FORMAT-01`): the pattern had been widened **four** times, each time by someone finding a row BY HAND, so now every row whose first cell starts with an id must yield that id or the audit fails naming the row. 📐 It found a fifth shape immediately — **2 of 800 rows use a hyphen-minus where the register uses an em dash**, latent. ⚠️ **The residual asked for the registry to be normalised to one row format and that is the WRONG fix** — there is one table shape; the only variance is whether the first cell carries a title (576 do, 155 do not), and normalising would delete 576 titles or invent 155.
  - 🔴 **AND `ALL CLEAN` CANNOT SEE A RECORD THAT IS FALSE. Twice in two days.** Every arm asks whether a record EXISTS and cross-references consistently; **none reads whether it is TRUE.** On 2026-11-06 it printed ALL CLEAN before and after a commit that fixed **five** wrong *"migration not applied"* claims, and on 2026-11-07 before and after a commit that fixed a false reachability claim in **five documents and a test comment** (`"the clearing variant is UNREACHABLE for §113, by construction — 0 of 612"`; re-measured, **126 of 936**). Neither was in any arm's population and neither is a defect in the script. ⚠️ **So "the documents are up to date" has two halves and this answers one:** mechanically consistent, which is not the same as correct. The other half is re-deriving the numbers a record states — and `CLAUDE.md` § *an item is a snapshot* already says so for backlog items. **It is equally true of a registry row, a principle, a ruling and a state block.**
- **PostToolUse state-block-check** (`state-block-check.py`): on a `feat(`/`fix(` commit, flags a dated **"state at end of day"** paragraph in `backlog.md` / `roadmap.md` that names an older commit than HEAD. **Measured 2026-09-17: the founder asked three times for the documents to be brought up to date, and each time they were — and each time the answer was stale within the hour.** `2ec6f0a` asserted *"state at END of 2026-09-17, 2,047 tests / 221 files"* and **six** more ships followed it; `e3c2a14` asserted 2,066/226 and one more followed. ⚠️ **Nothing in either commit was wrong when written** — both said "end of day" in the middle of the day, and the work carried on. ⚠️ **The asymmetry is the whole point:** on that same day every ID→registry row, ID→build-log entry, principle→amendment and invariant→registry row was correct on every check, because `ship-record-check.py` runs on every commit. The only things that rotted were the paragraphs where the assistant is the only check. A **docs** commit never fires it (that is how the block gets fixed, and it cannot name its own SHA), and a SHA outside a state paragraph is ignored. Advisory — a mid-feature commit is a legitimate reason to leave the block until the last push; it prompts, it never blocks. Tests: `python3 .claude/hooks/state-block-check.test.py` — 7 cases, both directions.
- **PostToolUse falsify-check** (`falsify-check.py`): prompts when a commit **ADDS** a test and never says how it was made to go red. An honest negative silences it. Noise measured before it shipped: it would speak on **7.0% of 1,050 commits**, and **70% of those already state it**. 🔴 **Falsifying it by hand found a false negative its own 12-case suite missed — the item id `GATE-FALSIFY-01` CONTAINS "FALSIFY", so every commit on that item silenced its own hook.** The subject is an identifier, not a claim; the statement is read from the BODY only. Tests: 14 cases.
- **PostToolUse push-docs-check** (`push-docs-check.py`): runs `audit-docs.sh --no-advance` on every `git push` and prints what is missing. ⚠️ **It exists because `audit-docs.sh` is a GIT-BASED check** — it compares shipped commits against the records, so it can only be right AFTER the commit, and answering *"are the docs up to date?"* from the edits you just made is answering from memory, which has been wrong every single time. `git push` is the last moment before the work leaves the machine. **Two of its misses are structural and recur every batch:** a state block cannot name its own SHA (so the last commit of a batch leaves it stale by construction, and a follow-up docs commit is required), and the id in the commit SCOPE must equal the id in the registry row and the build-log heading. Advisory; never blocks a push. ⚠️ `push` must be the git SUBCOMMAND: matched anywhere after `git`, `git stash push` and a grep over `app/api/push/` read as pushes (2026-12-05). Tests: 31 cases.
- **PostToolUse prose-ratio** (`prose-ratio-check.py`): on a commit whose SOURCE diff is mostly comment. 📐 **Measured 2026-11-13 by the hook's own `measure()`, three waves against the 50 commits before them: 421 of 683 added source lines were comment (62%) against a house practice of 48%** — the threshold is that 48% with headroom, not an invented number. 🔴 **And the first pair of figures was WRONG, which is the point:** I derived 54%/28% with `grep '^+ *//'`, which misses every continuation line of a `/** */` header, then gated with a regex that counts them — so the hook fired on the very history it was built to call normal. **A gate whose population differs from the one its number came from is measuring something else.** 🔴 **It exists because the defects were not in the engine code.** The prescription changes held through every review round; what kept failing was what was written around them — gates that could not fail, comments stating the wrong mechanism, numbers already false when read. Four rounds running found 0 code defects and only false statements. ⚠️ It cannot read a comment and tell you it is wrong; it refuses VOLUME, on the evidence that volume is where the errors were, and asks the two questions: *is every claim one you RAN*, and *which comment would a reader miss if it were deleted*. Advisory. Tests: 17 cases.
- 🔴 **`npm run test:hooks` RUNS ALL OF THE ABOVE, AND UNTIL 2026-10-13 NOTHING DID** (`HOOK-TEST-FIXTEST-01`). Twelve hook suites, **358 cases** in all (the runner's own summary line; it counts six shell suites besides) — `design-guard.test.py` with 72 cases, `coaching-guard.test.py` with 60 cases — executed only when somebody typed the filename. ⚠️ **Two plausible names covered neither:** `verify:hooks` is **eslint over `app/ components/ lib/`**, and `test:githooks` is the **shell pre-commit** only. `scripts/test-hooks.sh` is in `verify:ci`, so CI runs it, and it has **four** arms: **coverage** — every `.claude/hooks/*.py` must carry a `.test.py`, so the next hook proves itself on the way in — **execution**, every suite must pass — and, since 2026-11-08 (`HOOK-SUITE-HOLLOW-01`), **counted** and **ratcheted**. 🔴 **A suite that states no case total now FAILS, because unverified is never a pass:** `ship-record-check.test.py` printed `all checks passed`, the runner honestly reported `- cases`, and a suite gutted to that one line passed identically. ⚠️ **The premise had moved — the item said standardising five output formats was the bulk of the work; 10 of 11 already stated a total and exactly ONE did not.** `.claude/hooks/case-counts.txt` is the ratchet: a count may rise and may not silently fall (`npm run test:hooks -- --write`, with the reason in the commit). ⚠️ **`lib/hollowTestShapes.test.ts` cannot reach these** — it lints vitest TypeScript and these are Python, outside its glob by construction. Its population is **globbed, never listed**. ⚠️ **It also compares the case counts quoted in THIS section against what the suites actually run**, because when it was written CLAUDE.md claimed 50 and 67 where the real figures were **56 and 72**. **A number in a doc drifts; a number a script checks does not.** 🔴 **AND FOR THE SHELL SUITES ITS POPULATION WAS A HAND-TYPED LIST OF THREE AGAINST SEVEN ON DISK** (code review, 2026-11-13) — so `strip-comments.test.py`, added with its own documented count, was checked by nothing. Globbed now, and every suite carries its subject's name as an ALIAS, because three bullets count a suite as `Tests: N cases.` on a line naming only `<hook>.py` — the claim bound to nothing, the arm read *"no claim"* and skipped it in silence. **16 counts checked locally, up from 9 — 15 in CI**, where `verify-cap-config.test.sh` skips and is reported as NOT MEASURED rather than passing. ⚠️ **What the GATE WILL NOT CHECK is printed every run and is deliberately not a failure:** two ways a count escapes — it binds to no suite (an aggregate across all twelve belongs to no single one), or it is written in a qualified form the strict pattern does not match. 🔑 **The attribution pattern is TIGHT and the report's is WIDE, on purpose:** allowing a word before *cases* catches a real claim in this doc and would also make ordinary prose (*"found three more cases"*, written with a numeral) a claim that binds backwards and fails the build on correct writing. ⚠️ **And every globbed suite is now RUN, claim or no claim** — the claim check used to `continue` past the execution, so `scripts/vercel-should-build.test.sh` sat in the population and was executed by nothing at all. ⚠️ **And a count is attributed to its NEAREST suite name, not to the first one on the line** — `scripts/lib/doc-case-count.py` owns the rule and `scripts/lib/doc-case-count.test.py` holds its **28 cases**. Two earlier resolutions each claimed a NEIGHBOUR's count and each was green until an unrelated sentence moved: one read the first number on any line naming the suite, the next stripped only the text BEFORE the name, which leaves a foreign count after it. ⚠️ **A suite that SKIPS here is reported as not measured — never as a pass.**
- **PostToolUse** (`git commit`): two checks — the `/ship` backlog check, and a **coaching-doctrine backstop** verifying that a doctrine commit carries all three artifacts (principle §, `GENERATION_CONFIG` constant, verifier invariant + `plan-invariants.md` row). Moved here from `settings.local.json`.

### Global State Pattern
- Overrides and settings fetched once at `DashboardClient` level
- Passed as props to child components
- Avoids duplicate API calls and flash/inconsistency

### sessionStorage Keys (canonical)
- `zona_wizard_draft` — wizard form state persisted by `GeneratePlanScreen`. Written on every field change; restored on mount; cleared on `handleUsePlan` success. Client only.
- `zona_strength_guided_<date>` (**localStorage**) — a guided strength session's progress for that day (`STRENGTH_GUIDED.storageKey`). Written on every step; resumed for the same date and session; cleared on Done. Losing it costs a restart, nothing else.

### Plan Archive
- `plan_archive` Supabase table — previous plan stored before every `savePlanForUser` call. Migration: `20260424_plan_archive.sql`. No restore UI at v1 — data protection only.

### Post-run Reframe (POST-RUN-REFRAME-01)
- `session_reflections` Supabase table — composite key `(user_id, week_n, session_day)`. Migration: `20260522_session_reflections.sql`.
- PAID via `post_run_reframe` gate. Uses Sonnet (`ANTHROPIC_MODEL_DEEP`) — first always-on Sonnet surface for paid users; first cost-bearing AI per-reflection.
- Wired into BOTH `SessionScreen` reflect view (manual completion; the view renders in `components/dashboard/SessionPopupInner.tsx`) AND `PostRunScreen` (activity-linked, HealthKit or Strava) — `ReflectionInput` is shared. Both screens are functions inside `app/dashboard/DashboardClient.tsx`, not files of their own, so a filename search finds neither. If you change one path, check the other.
- **Risk gate silences the reframe** when overload signals fire (`coaching_flag='flag'`, 2+ flags in last 5, 3+ consecutive Heavy/Wrecked, or HR drift ≥15 bpm/≥10%). The UI renders an amber-rail warning instead of a reframe card — **no AIMark** on the warning (rule-engine output, not model). Logic: `lib/analysis/reframeRiskGate.ts`. Tested in `reframeRiskGate.test.ts`.
- Voice spec is locked in `docs/canonical/brand.md` § Reframe Voice. Regression suite: `docs/canonical/reframe-golden-cases.md` (cases A/B/C/D). If you change the prompt builder (`lib/ai/prompts/sessionReframe.ts`), run the golden suite first.

### Palette Regression
- Warm Slate is the current system (ADR-007)
- Legacy aliases bridge old System B token names to new values
- If you see `#0B132B`, `#5BC0BE`, `#F2C14E`, `#7B68EE` hardcoded in a component — fix it
- OG image (`app/api/og/route.tsx`) uses `BRAND.og.*` hex values — this is intentional (CSS vars can't work in `next/og`). Those values are marked `DEPRECATED` and will be updated with the Phase 2 OG image redesign.

### Hybrid Generation Pattern (R23+)

All plan generators follow the same shape:

1. **Deterministic rule engine** produces canonical plan JSON — no AI calls, always succeeds.
2. **AI enricher** optionally adds voice, coaching copy, and confidence score.
3. **Enricher failure is silent** — rule-engine output is returned unchanged if AI fails.

See `docs/architecture/ADR-006-hybrid-generation-pattern.md`.

### Configuration Singularity — No Hardcoded Coaching Numerics

**Doctrine:** Every coaching numeric, business-rule threshold, and tuning knob lives in named configuration. No magic numbers in `lib/plan/*` or `lib/coaching/*`.

| What | Where |
|---|---|
| Plan generation numerics (intensity ratios, phase fractions, taper depths, recovery cadences, injury caps, distance/time minimums, rounding precision, all percentages governing what the engine prescribes) | `lib/plan/generationConfig.ts → GENERATION_CONFIG` |
| Universal warm-up/main/cool-down structure | `lib/plan/sessionFormat.ts → SESSION_FORMAT` |
| Per-distance plan shape | `lib/plan/planSignatures.ts → PLAN_SIGNATURES` |
| Option A trial categories | `lib/featureGates.ts → FEATURE_GATES` — ⚠️ **moved out of `lib/plan/` on 2026-12-03 (`ENGINE-TIER-GATE-PLACEMENT-01`): what a tier buys is not a coaching numeric, and ADR-003 puts the decision at the route boundary. The gate functions are `lib/featureAccess.ts`** |
| Coaching scoring + load thresholds | `lib/coaching/constants.ts` (re-exports from `GENERATION_CONFIG` where overlapping) |
| Brand strings + pricing | `lib/brand.ts → BRAND`, `BRAND.PRICING` |

**Authority:** Architectural-principles skill (`INV-CFG-001…005`, `M-013`, `N-013`). ADR-009 establishes the pattern for plan generation; INV-CFG elevates it repo-wide.

**Backstop (mechanical since 2026-09-04):** Every entry in `GENERATION_CONFIG` has a corresponding section in `docs/canonical/CoachingPrinciples.md` explaining the principle behind the value. A numeric without a principle is a defect — and `lib/plan/configPrincipleSync.test.ts` now **fails the build** when a new key ships without one. 27 pre-existing keys are baselined as a debt register (a stale entry, i.e. one that has since gained a principle, also fails). This was doctrine with no check for months, which is how it drifted: **a rule that holds only while someone remembers is not a rule.**

**The second backstop — a PRINCIPLE is not a CONSUMER (`lib/plan/configConsumer.test.ts`, extended 2026-09-14).** `configPrincipleSync` proves a numeric is *explained*. It cannot tell you anything *reads* it, and a key can be authored, ratified by the board, documented, enforced by an invariant, and **inert** — the single most expensive failure class in this repo's history (§1's `INTENSITY_DISTRIBUTION` wrong for four months, §5's `SPECIFICITY_BY_PHASE` delivering 0% against a declared 60%, §17's half-unreachable `quality_categories_focus`). `configConsumer.test.ts` sorts every key on **five** surfaces — `GENERATION_CONFIG`, `PLAN_SIGNATURES`, `SESSION_FORMAT`, **session-catalogue row fields**, and `lib/coaching/constants.ts` — into **authority / declarative / superseded / registered debt**, and fails the build when a new key escapes all four.

> ⚠️ **Two limits, stated because green here does not mean "no decorative config".** It is substring-based and biased toward passing: a key named only in a comment counts as consumed, and **a key read only by a DEAD function in the same module counts as consumed.** It also scans top-level row fields only, not nested shapes inside `main_set_structure`.
>
> 🔴 **THAT SECOND LIMIT HAD A NAMED INSTANCE FOR 56 DAYS AND NOW HAS NONE** — `ZONE_DISCIPLINE_BANDS`, read only by `classifyZoneDiscipline`, which had no call sites. Both were **deleted 2026-11-08** (`ZONE-DISCIPLINE-BANDS-DEAD-01`), and the item it was filed from came straight out of this sentence: **the gate knew and could not act.** ⚠️ The limit is unchanged and still real — closing it needs call-graph reachability, not grep — so the next instance will pass exactly the same way with nothing to name it. **A declared limit with no live example is the dangerous kind.** ⚠️ And the item's own reason was WRONG about the table while right about the function: `scripts/trigger-audit.ts` was reading `.loose` throughout, and *"its 3 references are its own definition plus two comments"* was a count of the FUNCTION applied to the TABLE.

> ⚠️ **An unread number is not automatically a WRONG number** (§25 Amendment 1, 2026-09-14). `race_pace_pct` was found read by nothing and **deleted** from two catalogue rows as a "contradicting declaration" — while §25 ratified exactly that band one section away. "Read by nothing" is evidence a **consumer** is missing, not that the **value** is junk. Wire it, or find the principle that explains it. Deleting on that basis destroys ratified doctrine while looking like tidying.

> ⚠️ **The singularity can be bypassed by a file path, and was.** `peakKmByLevel` — 18 numerics setting peak weekly volume, the single most consequential figure in a plan — lived in `lib/plan/length.ts` rather than `generationConfig.ts`. So no principle explained it, `configPrincipleSync.test.ts` could not see it, and the coaching-guard hook did not fire on edits to that file. Every governance layer this project has, bypassed by a table being in the wrong place. It produced a ceiling that never asked what the runner already ran, and handed a 100 km/week marathoner a block peaking at 73. Moved into `GENERATION_CONFIG` under §106 (Coaching Board MAINT-PROFILE-01, 2026-09-11). **When you add a coaching numeric, the file it lives in is part of the decision.**

**Exempt:** Algorithm-formula constants (Daniels VDOT coefficients in `buildPaceFromVDOT`, Tanaka MaxHR `208 − 0.7 × age`) and structural constants (`7` for days/week, JS array indices) stay inline — they are not coaching choices.

**Tunability test (when in doubt):** if a coach could reasonably want to tune it → config. If it's a fact → inline.

### Plan Invariants — Constitutional Layer

Every generated plan is mechanically validated against `CoachingPrinciples.md` by **the gate**, `lib/engine/gate.ts → gateViolations()`: the independent verifier (`lib/engine/verifier/verifyPlan.ts`) plus its one held check. `generateRulePlan()` judges its output through `judgeForConstruction()`: throws on `error`-severity violations in `NODE_ENV=development` / `test`; logs to `console.error` in production (no user-facing failure); throws everywhere on a rule it could not evaluate. ⚠️ **`validatePlan()` was deleted in ADR-027 B8 (2026-12-06)**; older docs that name it mean the gate now.

This closes the gap between "principle written" and "engine respects it". Three layers, one source of truth:

1. **Principle** — `CoachingPrinciples.md`
2. **Numeric** — `GENERATION_CONFIG`
3. **Mechanical check** — a verifier predicate, judged through `gateViolations()`

When all three agree, the engine is provably honouring its constitution.

**Tooling:**
- `npm run review:coaching` — **the whole coaching measurement protocol, in order, one scorecard.** Seven steps, seven questions no other step answers: does every case still generate · and still generate WITH a foundation block composed on · do slow runners with an ambitious goal get paces they can run, sessions big enough and every overrun said (added 2026-10-27, RCA-1026) · what share of the weighted population gets a plan we would hand over · WHICH runners are failing and what a refused one actually receives · would a coach object · do the plans actually BUILD the runner. **Run it after every coaching-engine change, and periodically regardless**; `--fast` skips the two corpus runs (~16s vs ~70s). ⚠️ **Order is not arbitrary** — generate first, so a doctrine change that broke a case is loud before a sweep tells you the same thing less specifically. 🔴 **A RATE MOVING IS NOT AUTOMATICALLY GOOD NEWS**: the engine can move, the DEFINITION can move, or the POPULATION can move, and **only the first is progress** (`ZERO-REJECTION-SERVED-01` moved the marathon 78.7% → 89.8% with **not one plan changed**). ⚠️ **It prints what none of the seven can see** at the end of every run, deliberately — a scorecard showing only green ticks is how "all clear" comes to mean "the things this script looks at are fine". **Owner: `docs/canonical/coaching-measurement.md`.** The CI coaching-review trigger runs this, not a subset.
- `npm run cohort:shape` — **"did my change reshape WHO GETS WHAT KIND OF PLAN?"** The third question, and the one that used to have no answer. `verify` proves plans are VALID; `verify:parity` proves they are UNCHANGED; **neither can see a cohort being reclassified.** On 2026-09-11 extending §81's obligation to structured sessions took `volume_profile: 'maintenance'` from 20% to 80% of plans at a 30-minute weekday cap — a +60pp swing, the magnitude the Coaching Board had REJECTED five days earlier — and the suite stayed green the whole time: 16,038 plans, zero violations, nothing to see. Runs an **exhaustive, un-sampled, clock-independent** grid (`lib/plan/cohortGrid.ts` — **41,472 inputs** as of 2026-10-05; it has been widened five times and the count moves, so read it from the file, not from here) and compares rates against a committed baseline: maintenance, constrained-by-inputs, volume-constrained, time-compressed, constraint-note, no-quality, early-onset, mean quality per build week, mean delivered peak, mean plan length, **and maintenance per distance** (an aggregate can hold flat while marathon swings). Enforced on every build by `cohortShape.test.ts`, inside `npm run verify`. **A move is not automatically wrong — it is automatically something to DECLARE with a number before shipping.** Re-baseline with `npm run cohort:shape -- --write` and say in the commit which number moved and why; the JSON diff is the statement. Never re-baseline to turn a test green. Falsification-tested against the real §81 incident, a volume-cap change, and a grid that stops generating.
- `npm run measure:fitness` — **"does this plan actually BUILD the runner, and far enough to finish the race safely?"** The FOURTH question, and the one that had no answer until 2026-09-17. `verify` proves plans are VALID; `verify:parity` proves they are UNCHANGED; `cohort:shape` proves the POPULATION has not shifted. **None of them can see a plan that is valid, unchanged, correctly classified — and useless.** Measured that day: an injury-history runner got **eighteen weeks that ended on the weekly volume they started** (net build **+6% against +91%** for an identical healthy twin; **28.9%** of injury plans never exceeded week 1; **66.7%** for masters), and a knee-history runner reached a marathon start line having never run beyond **14 km**. Every other check was green throughout. ⚠️ **It also constructs the injury × masters cohort explicitly**, because that cell exists in NEITHER grid (`cohortGrid` does not vary injury; `targetedGrid` is all age 40) and the arithmetic said it was the worst case — the same "the corpus cannot reach it" class as the liveness failures. Gated on every build by `lib/plan/planFitness.test.ts`: `neverBuildsPct` rising above zero fails with **no tolerance**, and build/specificity regressions fail at 5pp/3pp. Re-baseline with `npm run measure:fitness -- --write` **only with a declared reason**, exactly as `cohort:shape` requires. ⚠️ **It was NOT gated for the first hours of its life** — it ran when someone typed it — and this repo's own history (the liveness debt, decorative config, the eslint rule installed but never configured) says a check that depends on remembering is a check that does not run.
- 🔴 **A MEASUREMENT CORPUS MUST BUILD THE SHAPE THE WIZARD POSTS, AND SIX OF THEM DID NOT** (`COHORT-GRID-UNSET-LEVEL-01`, 2026-11-03). `input.fitness_level` is the API's **structural** override: supplied, it stands in for the §79 assessment and wins outright inside `resolveLevels`. **No production caller sets it** — `GeneratePlanScreen` sends the runner's level on `user_declared_level`, accepted or overridden, and a declaration binds structure **downward only**. Every corpus filled it in anyway: `useCaseEnvelope`, `cohortGrid` (41,472/41,472), `targetedGrid`, `slowGoalGrid`, charity persona M6, the liveness §116 fixture and `measure-plan-fitness.ts`'s hand-built injury × masters cohort — **so `structural === intensity` on every row and §79's two-signal disagreement, the entire reason §79 exists, was unreachable by all three gates above plus `audit:plans` and the strength sweep.** Fixing it moved the structural band on **19,008 of 41,472 `cohortGrid` rows (45.8%) and the intensity band on 0** (`targetedGrid` 4,608 of 6,144 and 1,536), which is why no check reading the quality ceiling could ever have caught it. Held by `lib/plan/corpusProductionShape.test.ts`, whose completeness arm **walks the import closure of every script behind the eight coaching gates** rather than listing them. ⚠️ **Three rules read the raw field correctly and must keep doing so** (the owner's API rung, `engine.ts`'s refusal telemetry, and §117's peak gate held raw pending its own sitting); five did not, and three of those had **never fired for any runner**. ⚠️ **Use `derivedLevelsFor`, never `resolveLevels`, when you need the level a plan is built at** — it composes `vdotFor` first; skipping it read 25.0% where the answer was 45.8%. ✅ **The parity grid is no longer level-set** (`PARITY-GRID-UNSET-LEVEL-01`, shipped 2026-11-07): `scripts/verify-parity.ts` sends `user_declared_level` and names `fitness_level` 0 times. ⚠️ It still fixes `age`, `resting_hr` and `max_hr` on every row, so IDENTICAL still proves *"I changed no generation code"* more than *"this rule is correct for the runners the wizard sends"*.
- `npm run invariant:liveness` — **"can each rule still be made to FAIL?"** `verify:invariants` proves every registered invariant (**171** as of 2026-11-21, `INVARIANT_CODES.length` in `lib/plan/invariants.ts`) is registered, declared and do not FALSE-fire on three canonical cases. It says nothing about the opposite and more important property: that a rule can fire **at all**. This repo has shipped a green tick with nothing behind it more than once (`--section-gap`, the decorative-config family, D9's `flexShrink` that could never fire, §97's two inert gates). ⚠️ **The obvious measurement is the wrong one:** when this shipped, 86 of the then-93 invariants never fired across 621 generated plans, and that is exactly what a HEALTHY engine looks like — an invariant is meant to be silent, so silence cannot tell a working rule from a dead one. So the harness **deliberately breaks valid plans** (**104** in `MUTATIONS` as of 2026-11-21, besides the maintenance and base-build batteries: strip a field, invert the volume curve, make every week a peak, make the long run 90% of the week) and records which rules wake up. A rule nothing wakes is **UNPROVEN, not proven dead**, and lands in `__fixtures__/invariantLivenessBaseline.json` with a reason — `corpus` (the harness never builds that plan SHAPE — maintenance has its own generator; foundation / recalibration / ultra are outside the cohort grid), `mutation` (the battery does not reach that field yet), `static` (the rule reads module constants, not the plan, so a `Plan => void` cannot reach it by construction), or `unclassified` (**the column that should shrink** — **0 as of 2026-09-17**, LIVENESS-DEBT-01). ⚠️ **Three times now the debt has been the SAMPLE, not the rules** — the by-shape dedup (2026-09-12), the shape KEY (2026-09-15), and the fact that a round-robin over three corpora only ever consumes their HEADS (2026-09-17, when zero of the 64 probed plans had an injury history and zero were marathons). Each corpus is now walked by a coprime stride so every prefix is spread. **When a rule reads as unwakeable, suspect the corpus before the rule.** Enforced by `invariantLiveness.test.ts` inside `npm run verify`: a NEW invariant nothing can wake fails the build, so the next one proves itself on the way in. Same debt-register pattern as SWEEP-BASELINE-01. Delivered 2026-09-11 as test-coverage proposal #5.
- `npm run verify:parity [commit]` — **"did my change alter what the engine generates?"** Defaults to `HEAD~1`. Checks the baseline out into a throwaway worktree, copies itself in (so both sides run an identical grid), generates **6,642** cases (`EXPECTED_ROWS`, 2026-12-07: a 5,832-row cartesian grid of every distance × both tiers × injury profiles × levels × volumes, plus six appended blocks for HSR, DST, extra injuries, benchmarks, low volume and training age; read the figure from `EXPECTED_ROWS`, not from here), with a pinned `planStart` — and diffs stable plan hashes. Refusals are compared too, so an input that used to be refused and now generates is caught. **This answers a different question from the sweep:** the sweep proves plans are *valid*, parity proves they are *unchanged*. After any refactor in `lib/plan/`, "no new violations" is not the same claim as "identical output". Wall-clock fields are stripped (`meta.generated_at` made the first version report all 2,592 plans as changed), and it exits 2 rather than comparing if either side returns an incomplete row set. Not part of `npm run verify` — it needs a baseline commit and makes worktrees. ⚠️ **IDENTICAL is not the same as VERIFIED.** The grid pins `plan_start`, so it contains no pre-plan-runway cases at all and was structurally blind to FOUNDATION-LONG-RUNWAY-01 (2026-09-15) — which came back byte-for-byte identical on a change that adds a runner-facing note to thousands of real plans. Before quoting a clean parity run as evidence, check the grid actually varies the thing you changed.
- `scripts/r23-phase7-validation.ts` — archetype matrix; runs under `NODE_ENV=test` so violations break the suite.
- `scripts/property-validate-plans.ts` — property sweep across a wide input grid (race × fitness × days × volume × injuries × ...). Catches edge cases the archetype matrix misses. Exit 1 on any violation. **Also gates INPUT COVERAGE (2026-09-04):** it fails if any `GeneratorInput` field is never varied by the grid, because "15,973 plans, 0 violations" is only safety for the inputs actually swept — that class had shipped four separate defect families behind a green run. Field names are parsed from the type declaration, never listed. Violations are baselined as a debt register in the script (`SWEEP-BASELINE-01`), so anything NEW fails while known debt is tracked rather than hidden.

**When changing engine behaviour or adding a coaching principle:** add the invariant in the same commit: a predicate in `verifyPlan.ts`, its row in `lib/engine/catalogue/rules.ts`, its code in `INVARIANT_CODES` (`npm run verify:invariants` holds the predicates and `INVARIANT_CODES` equal; `gate.test.ts` holds the catalogue against the predicates). See `docs/canonical/plan-invariants.md` for the full registry and the procedure.

### The Coaching Board — the layer above (ADR-017)

The three layers above guarantee the engine **honours what was decided**. None of them can tell you whether the decision was **right** — the gate will enforce a bad principle with perfect fidelity. At 80 principles, spotting that a new one contradicts an existing one is also past what any reviewer holds in working memory.

The **Coaching Board** (`/coaching-board`) is the fourth layer. If the gate is the judiciary and `GENERATION_CONFIG` is the statute book, the board is the legislature — it authors and amends the constitution.

| | Coaching Board | SLT (`/slt-review`) |
|---|---|---|
| Rules on | Is it coaching-**correct**? | Should we **build** it, for whom, at what tier? |
| Seats | Hutchinson (chair), Seiler, McMillan, Willy, Sims, Blagrove *(strength, 2026-10-16)* | Sutherland, Fried, Hutchinson *(coaching chair)*, Wood, Zhuo *(design chair)* |
| Output | Principle § + config constant + verifier invariant | Tier tag + build/don't-build |

- **The board's INCORRECT ruling is a veto.** The SLT cannot overrule it commercially (INV-COACH-003). Hutchinson holds both seats and carries escalations up.
- **Convening is automatic** — `.claude/hooks/coaching-guard.py` fires on any edit to a doctrine file. Do not rely on remembering.
- **Doctrine files**: `CoachingPrinciples.md`, `session-catalogue.md`, `zone-rules.md`, `coaching-rules.md`, `generationConfig.ts`, `planSignatures.ts`, `sessionFormat.ts`, **`sessionCatalogueData.ts`**; strength: **`StrengthPrinciples.md`**, **`packages/strength/config.ts`**, **`packages/strength/catalogue.ts`** (ADR-024).
- **Exempt** (state it in one line and proceed): defect fixes restoring documented intent, formatting, no-behaviour-delta refactors.
- **Who owns what** → `docs/canonical/ownership-map.md` is the **single owner** of the ownership question for all three bodies plus the founder, and carries the ratified seam rule: **design owns the encoding, coaching owns the meaning, the SLT owns the price.** Do not restate ownership anywhere else.
- **Zone-label trap**: Zonna's five-zone model is canonical — **Z2 is easy, Z3 is the grey zone**. Seiler's three-zone model calls the *moderate* band "Zone 2". Translate external reasoning on the way in (INV-COACH-004).

### The Design Board — the same layer, for what the runner SEES (ADR-023)

`ui-patterns.md`, the tokens in `globals.css`, and the markup tests are the pattern /
token / check stack for design. They guarantee the product **honours what was decided**
and, exactly like the plan gate, they will enforce a dull screen with perfect fidelity.

The **Design Board** (`/design-board`) is the body above them: **Julie Zhuo (chair),
Miklu Silvanto, Kathy Sierra, Luke Wroblewski, Brian Collins.** It sits **below the SLT and above
build**, and it owns UI and UX.

| | Coaching Board | Design Board | SLT |
|---|---|---|---|
| Rules on | Is it coaching-**correct**? | Is it right for the **person using it**? | Should we **build** it, for whom, at what tier? |
| Output | Principle § + config constant + invariant | Pattern + token/constant + mechanical check + register row | Tier tag + build/don't-build |
| Register | `coaching-rulings.md` | `design-rulings.md` | decision notes |
| Veto? | **Yes** — binds the SLT | **No** — SLT may overturn on cost, **and the overturn is recorded** | — |

- **Read `docs/canonical/design-rulings.md` before any design work.** The settled-ground
  scan is to this board what the conflict scan is to the Coaching Board, and it exists
  because dead design decisions were measurably re-proposed: the v3 handoff asked for
  three things already decided against, **two of them the same day**.
- **Convening is automatic** — `.claude/hooks/design-guard.py`, on the file tools **and**
  Bash. A **new screen, shared component or marketing section** is a hard trigger.
- **Doctrine files**: `ui-patterns.md`, `ux-principles.md`, `screen-architecture.md`,
  `design-rulings.md`, `app/globals.css`.
- **Not the board's**: what the engine prescribes, and **any claim about outcomes or
  physiology on any surface including marketing** (→ Coaching Board, per the W-03
  precedent); tier, price, roadmap order (→ SLT); locked brand strings and voice
  (→ `brand.md`).
- **The escalation joint is sound.** Zhuo chairs this board **and holds an SLT seat**
  (taken from Traynor, 2026-09-22) — the same dual-hat mechanism as Hutchinson's, which is
  what makes ADR-017's escalation work. Zhuo carries design escalations up (ADR-023 §5).
- **Who owns what** → `docs/canonical/ownership-map.md`. Ratified 2026-09-22: the board also owns `lib/format.ts` (ADR-015 display formatting), `promptDistanceFormatters`, AIMark provenance, and ADR-007/008 by amendment. ⚠️ **The six restraint rules in `brand.md` are PENDING a founder ruling and bind the board until then.**
- ⚠️ **Rule on the measurement, not the impression.** Where a measurement exists the board
  takes it and names the surface and the method. The website audit found **no type scale
  at all** and an H1:H2 step of **1.02×**, neither visible by looking; in the same period a
  capture artefact was read as a layout defect **and** a real defect was dismissed as a
  capture artefact.

### Auth at the Route Boundary

`lib/plan/*` modules are pure functions of inputs and a `tier` parameter. The API route is the auth boundary. See ADR-003.

### Free Users Are Never Abandoned

Gate richness (AI labels, coaching voice), never gate access (the plan itself, the session card, the log action).

---

## Redesign Progress

**Phase 1 — shipped (branch: redesign/phase-1-tokens)**
- Warm Slate palette live in `globals.css` (ADR-007)
- Dark mode removed (ADR-008)
- Calendar screen retired
- Welcome screen retired
- Smoke tracker removed from all UI
- Strava screen nav entry removed (admin URL still works)
- All hardcoded `BRAND` string references fixed
- `BRAND.appStoreSubtitle` and `BRAND.signinSub` added to `lib/brand.ts`
- ADR-007 and ADR-008 written
- ADR-001 and ADR-004 marked superseded

**Phase 2 — shipped**
- Full visual redesign: Today, Session Detail, Plan screens
- New components: Restraint card, Plan arc, RPE filling-bar, Coach note block, Pending adjustment card

**Phase 3 — shipped**
- Remaining screens: Me, Coach, Wizard, Upgrade, Benchmark redesigned
- Session type colours consistent across all surfaces
- Note: four files (BenchmarkUpdateScreen, GeneratingCeremony, GeneratePlanScreen, UpgradeScreen) reverted to legacy aliases post-merge; aliases bridged in globals.css

**Phase 4 — major items shipped (was: target May 10 TestFlight)**
- B-001: BenchmarkUpdateScreen wired into DashboardClient router
- B-002: `orientation_seen` migration + first-plan-only trigger
- "Careful Now" section label in MeScreen (SectionLabel — ui-patterns.md §17)
- Personalisation wins (PROFILE-ADJ-02 — recent tweaks log on MeScreen)
- AI coaching depth pass (AI-DEPTH-01 + AI-DEPTH-02a + AI-DEPTH-04 + AI-DEPTH-07 + AI-DEPTH-10) — see feature-registry
- Native plumbing (Strava OAuth on native, iOS push notifications via APNs, Subscription disclosure)
- Remaining Phase 4 polish tasks (dead code, empty states, accessibility) folded into ongoing maintenance

**Post-Phase-4 wave — shipped 2026-05-14**
- POST-RUN-02: post-run journey resolves at the read (auto-match CTA + analysis state + Done → SessionScreen)
- PLAN-REDESIGN-01: Plan screen redesign (voice card + Warm Slate token migration + Now/Next/Later sections + WeekStripCard)
- HOLD-THE-ZONE-01: brand visibility across the app (ZoneBar primitive + Hold-the-zone eyebrow + post-plan zone intro + Session Detail prescription card + MeScreen zone promotion)
- Bug fixes: swap/move override resolution (`lib/plan/effectiveSessions.ts` shared between daily-coach-note and missed-session prompt), APNs `aps-environment` entitlement

---

## Workflow Rules

- Build-check locally before pushing
- 🔴 **RUN THE FULL SUITE BEFORE A PUSH, NOT THE SUITES FOR THE FILES YOU TOUCHED.** The rule stands and running the suite is what found the case below — but ⚠️ **the evidence first written here was WRONG and is corrected (`GOALPACE-5K-CLOCK-01`, 2026-11-07).** This line said `main` was red **from 2026-10-27 to 2026-11-07, 257 commits**, on `lib/plan/goalPace5k.test.ts` (3 of 12), bisected to `0a110e8d`. Run at a set system time: **12/12 on 2026-10-27, 12/12 on 2026-11-06, 3 red on 2026-11-07.** It went red the morning it was read, by one commit, not 257.
- 🔴 **AND THE CORRECTION IS THE MORE USEFUL RULE: A BISECT CANNOT DISTINGUISH A COMMIT THAT BROKE A TEST FROM A TEST THAT EXPIRED.** Every step runs at **today's** clock, so a time-dependent test reads as broken at the commit that introduced it — `0a110e8d` is where the fixture was authored, not where it failed. **Before a bisect result becomes a cause, run the file at the old date**; `vi.setSystemTime` is enough. The real cause was §10's staleness ramp crossing a 1% block at exactly four weeks past a pinned `benchmark_date`, taking the fixture's goal from 4.66% to 5.44% across §120 Am. 2's 5% line. ⚠️ **`PINNED-CLOCK-01`'s remedy — hand the fixed date to the engine — is INSUFFICIENT BY DESIGN**, and that file's own build-log entry predicted it (*"the gate only knows two names for a pinned date"*): `vdotFor` is handed `new Date()` deliberately, because the ramp measures how long ago the runner actually RAN. A test can pin its generation date on every call, as this one did, and still age. **Derive a benchmark date from today (`slowGoalDates`); never pin the literal** — gated by a third arm on `pinnedClock.test.ts`
- ✅ **IT IS A GATE NOW, NOT A RULE — founder decision, 2026-11-07.** `.githooks/pre-push` runs `tsc --noEmit`, then **data reality** (below), then **`backlog:verify`**, then **the full `vitest run`**, and **blocks the push** on any of them. 🔴 **The records arm was added 2026-11-30 because a CONTRACT CITING A FILE THAT DOES NOT EXIST SHIPPED IN SIX CONSECUTIVE ADR-027 BRICKS** — B4m fixed it and B4n, B4o, B4p, B4q and B4s each reintroduced it, because the short form (`verifier/verifyPlan.ts`) reads perfectly in prose and resolves to nothing. `backlog:verify` § 1b catches it and was only in `verify:ci`, so **CI caught it five minutes AFTER the push, three times**. ⚠️ **It costs ~90s and runs SECOND** (tsc ~20s · records ~90s · suite ~3min — fail cheap before failing slow), with its own named override `ZONNA_SKIP_RECORDS=1`. 🔴 **AND THE IMMEDIATE CAUSE WAS MY OWN READER, NOT THE GATE:** the local run that should have caught B4s was invoked as `npm run backlog:verify > log 2>&1 & wait; echo $?`, which reports **`wait`'s** status, not the script's — it printed `0` where the real exit was `1`, and the commit message then claimed `backlog:verify 0`. **Second discarded exit code in one session** (the first was a `>/dev/null`). A hook cannot be misread by the person pushing. ⚠️ **The injection contract is a plain space-separated word list:** the hook expands `$TSC`/`$RECORDS`/`$RUNNER` UNQUOTED, so a test command carrying quotes or a `;` is word-split and its operator silently dropped — a case written that way reported a GREEN push for a RED arm. Anything beyond a word list goes in a scratch file. It lives in `.githooks` (the repo's `core.hooksPath`), so it covers **every push from this machine**, not only the ones an assistant makes. ⚠️ **It costs ~3 minutes on every push** — taken deliberately, and cheap because pushes here are batched per wave rather than per commit. `tsc` runs first because it is ~20s and fails cheap. ⚠️ **The override is NAMED AND LOUD on purpose:** `ZONNA_SKIP_SUITE=1 git push` prints what it skipped and **still runs `tsc`** — because the alternative people reach for is `git push --no-verify`, which skips everything and says nothing, and this repo has recorded four times that a guard firing on ordinary work gets switched off entirely. Tests: `bash .githooks/pre-push.test.sh` — **29 cases**, wired into `test:githooks` (so `verify:ci` runs them), with the two commands injectable (`ZONNA_TSC_CMD` / `ZONNA_TEST_CMD`) for the same reason `verify-cap-config.mjs` takes `CAP_CONFIG_PATH`. 🔴 **Falsified end-to-end, not just in unit cases:** a test was deliberately broken and a REAL `git push` was attempted and refused. One case exists only because *"an allow-by-default arm is not a check"* — it asserts the runner is **actually invoked**, since a hook that silently never runs it passes every other case
- 🔴 **THE RUN RECORD HAS A DATA CONTRACT, AND EVERY PUSH THAT TOUCHES IT IS CHECKED AGAINST PRODUCTION** (`DATA-CONTRACT-RUNS-01`, 2026-12-20). The founder's last 30 runs had heart rate on 13: the HR retry had rejected every stored date since it shipped (`HK-HR-RETRY-DATE-01`), and nothing noticed because nothing said the field should be full. **`docs/contracts/data/run-record.md`** covers every field of `strava_activities`, `health_daily_samples` and `session_completions`: format, system of record, transform, producers, how full it must be, and which files use it. The declared half is `lib/contracts/runRecordContract.ts`; readers, writers and users are **derived from the code** and the doc is generated (`npm run contract:run-record`). `runRecordContract.test.ts` fails the build if a column, producer, writer or the doc drifts. **`npm run check:data-reality`** reads production (read-only) and fails on a NEW or WORSE finding: an `always` field with nulls, a `never` field with values, a value outside its declared vocabulary, or a gap check (HR lost from runners whose other runs have it, duplicate runs, recovery data that stopped). Known findings are declared, with an item, in `lib/__fixtures__/runRecordRealityBaseline.json`; a declared count with an instance newer than its declaration date is WORSE (old instances ageing out must not make room for new ones), and a declared finding that FELL is printed with the `--write` command to lock it in (advisory: a count also falls when old instances age out of the window). `--write` only ever LOWERS on its own; a new, worse or fresh finding is declared only when named in `--declare`, so locking in an improvement cannot sweep a regression in. The pre-push hook runs it when the pushed range touches a covered file; override `ZONNA_SKIP_DATA_REALITY=1`. ⚠️ **Its first run corrected the contract itself:** I typed the fatigue and coaching-flag vocabularies by hand and production had `Fresh` and `watch`; both now come from their owners. 🔻 **It needs `.env.local`, so CI cannot run it**; the push hook is where it binds.
- ✅ **THE SUITE RUNS AT 6 WORKERS LOCALLY, AND IT IS MEASURED** (`SUITE-POOL-WALLCLOCK-01`, 2026-11-08). 12 full-suite runs, 4/6/9/10 workers, three each, on a 10-core machine: **4 → 194.9s wall / 119.2s test-time / 17 over 1s · 6 → 180.4 / 141.3 / 19 · 9 (the old default) → 183.6 / 194.7 / 25 · 10 → 186.1 / 217.5 / 30.** 🔑 **The two numbers trade only BELOW 6** — from 6 to 10 both get worse together, so 6 beats the default on **both** axes (−3.2s wall, **−53.4s test-time, −27%**). ⚠️ **LOCAL ONLY** (`process.env.CI ? {} : { maxWorkers: 6 }`): `ubuntu-latest` has 2–4 cores and applying a 10-core result there is the denominator error this repo keeps paying for. ⚠️ **Changing the pool moves every duration baseline entry** — re-baseline with `npm run check:slow -- --write` and the reason in the commit, never to go green.
- 🔴 **A DEAD DECLARATION LEAVES NO TRACE HERE, AND NOTHING LOOKED FOR ONE** (`GUARD-UNUSED-DECL-01`, 2026-11-29). `tsconfig.json` has **`noUnusedLocals` OFF**, `verify:hooks` is **eslint react-hooks only**, and `tsc --noEmit` is silent about an import nobody reads — so an orphaned import, local, parameter or whole function is invisible to every gate. ADR-027's strangler **creates them by construction**: each brick moves a function and orphans whatever only it used. 📐 **The compiler flag that already existed, run as a census: 17 in `ruleEngine.ts` of which ONE was that day's move, and 332 repo-wide.** 🔴 **AND `--noUnusedLocals` DOES NOT COVER PARAMETERS, which this entry, the script header and the baseline's reason field all claimed it did** — code review measured it. `--noUnusedParameters` added: **+32, 320 → 352 across 137 files**; making the claim true beat retracting it. ⚠️ **B4r's remedy was a HAND-ROLLED one-reference grep over the two names I happened to expect** — a check whose population is the names you remember is not a check. ✅ **`npm run check:unused` (`scripts/check-unused.mjs`), in `verify:ci`.** A **RATCHET, per file**: `lib/__fixtures__/unusedDeclBaseline.json` holds the declared debt (**352 across 137 files** after this brick removed 12 diagnostics from `ruleEngine.ts` — 11 import diagnostics plus `DAY_INDEX`, taking that file 17 → 5 under locals-only and **6** under both flags); debt may FALL freely and may **not RISE**, and `--write` re-baselines with the reason in the commit. ⚠️ **PER FILE, never a total** — a total lets a new dead import hide behind a deletion elsewhere, which is *a threshold cannot see a missing member* in a different costume. ⚠️ **Turning the flags on in `tsconfig.json` would fail the build 352 times and be reverted within the hour**, which this repo has recorded four times as equivalent to having no guard. ⚠️ **FOUR REFUSAL ARMS, THREE ADDED AFTER CODE REVIEW FALSIFIED THE FIRST CUT, because unverified is never a pass:** zero diagnostics against a non-empty baseline · a non-unused type error or an unknown unused-family code (**fired on the very first run**, on TS6198) · 🔴 **a compiler exit of 3+, where `|| true` had been discarding the status entirely — one diagnostic against the real baseline printed `✓ 131 file(s) improved` and exited 0, so a compile that DIED read as a tree that got better.** ⚠️ **AND THE FIRST REPAIR WAS WRONG AND REFUSED A GOOD RUN: I gated on `> 1`, reading TypeScript's `ExitStatus` names as if they meant what they sound like. MEASURED, same program, same day: with `--noUnusedParameters --listFiles` tsc returns **1**, with `--noUnusedLocals` alone it returns **2** — so the exit code does not discriminate *diagnostics* from *died* at all.** 🔑 **The discriminator is the CONTENT**, and the arm that actually catches a dead compile is the population one below. This also explains an exit 2 recorded an hour earlier as unexplained: it was this arm firing correctly on its own false premise · 🔴 **an ABSENT baseline, which silently became `{files:{}}` and disarmed the zero-diagnostic arm** (`test-hooks.sh` already records that as *the one state in which a gutted suite passes*) · **a baselined file missing from `--listFiles`**, whose count is an absence rather than a zero. 🔻 **WHAT IT WILL NOT CHECK, printed every run: an unused EXPORT.** `noUnusedLocals` is module-scoped, so a function exported and imported by nobody is invisible to it; that is a `knip`/`ts-prune`-shaped gate and a separate decision. Tests: `bash scripts/check-unused.test.sh` — **19 cases**, both directions, the compiler injected via `ZONNA_TSC_CMD` and the baseline via `ZONNA_UNUSED_BASELINE` for the same reason `verify-cap-config.mjs` takes `CAP_CONFIG_PATH`; **every case asserts WHICH ARM fired**. ⚠️ It was 12 and **two were byte-identical, so the claim of 12 covered 11**; and **TWO cases passed the WRONG arm** — a `TS6999` that is not `TS61xx`, and a fatal-exit case using an argv flag the script ignores. All three are kept with their reasons.
- 🔑 **`check:slow`'s DRIFT_TOLERANCE IS 1.4 AND IT NOW BEHAVES AS 1.4** (`CHECK-SLOW-NOISE-01`, 2026-11-08). It was **3.5** on the largest test in the suite, from two compounding denominators: **`LOAD` included the test being judged**, so a test that grows inflates its own threshold (`targetedGrid` is 14.0% of the suite), **and the baseline was six weeks stale** — 🔴 **and the attribution is the opposite way round from how I first wrote it: self-exclusion is worth 3.50x → 3.01x (0.49) and the FRESH BASELINE 3.01x → 1.37x (1.63, the dominant cause). The thing with no gate was the thing that mattered**. `loadForTest` excludes the test from whichever sides it exists on, and **both** rules reach it. ⚠️ **A green duration gate proves nothing on its own** — it was replayed against 11 real reports at load 1.39×–2.57× (identical verdict) AND all three rules were falsified, which is what found the 3.5. ⚠️ **Mutate ABOVE the threshold or the falsification is worthless:** three attempts stayed green because the planted numbers were under the line. 🔴 **AND THE WHOLE GATE WAS READING A REPORT FROM TWO DAYS EARLIER** (`CHECK-SLOW-STALE-01`, 2026-11-10). **Only `npm run test` writes `.vitest-report.json`; a bare `npx vitest run` does not** — so it printed `✓ 21 slow test(s), all baselined` against an 11-08 report holding **0 occurrences** of the ~16s test file added that morning. ⚠️ **`existsSync` was the only freshness arm and it answers a different question: the file EXISTED.** `reportStaleVerdict` now refuses when any `*.test.ts` is newer than the report, naming the file and the gap, and **`unknown` is a refusal, not a pass**. Falsified against the live stale report (2,754 min) and three mutations; the predicate lives in `lib/ops/testDurationRules.ts` for the reason that module's header gives, so the test can reach it without `process.exit` killing the worker. 📐 **AND THE COST WAS MEASURABLE, NOT HYPOTHETICAL: re-baselining against a fresh report took the register 21 → 30 entries.** Eight tests besides the new one had crossed the 1,000 ms reporting line over those two days and **the gate had never said so**, so eight slow tests entered the suite unflagged and unreasoned. Each now carries a written reason. ⚠️ **RE-DERIVED 2026-11-29: it is `✓ 36 slow test(s), all baselined` against a 39-entry register, and this line said 30** — a snapshot, not a property. Read it from the command.
- ✅ **CI IS READABLE NOW, AND THE FIRST READ MEASURED THE COST OF IT NOT HAVING BEEN** (2026-11-26). `gh` is installed and authorised (`russhe01`, WRITE on `Service-Nerd/zona`), so `gh run list --workflow=verify.yml` answers the question this line used to call *“unverifiable from this machine”*. 🔴 **The answer: CI was red from 2026-11-16 21:21 to 2026-11-26 08:29 — 46 failed runs, nine days and twenty-three hours, and not one was read.** `verify:ci` is an `&&` chain that stops at its first failure, so for those nine days CI was not checking most of what it exists to check. ⚠️ **The resolution was NOT to widen the push gate.** The hook runs `tsc` + vitest and CI already ran the rest; adding `verify:ci` to the hook would have cost ~10 minutes a push to repeat work CI was doing. **The defect was never that the check did not run — it was that the answer existed and nobody collected it.** Read it on every wave. ⚠️ 29 of 100 runs show `cancelled`, which is the workflow's own `cancel-in-progress`: **the last commit of a batch is the only one actually verified**, so two quick pushes discard the first verdict
- ✅ **CI RUNS `verify:ci` AS PARALLEL SLICES, NOT ONE CHAIN** (`CI-VERIFY-CHAIN-SPLIT-01`, 2026-12-04). `scripts/ci-group.mjs` reads the chain from `package.json` (still the single owner of what must pass) and runs one slice per matrix job, the vitest suite as four shards; a slice runs every step and reports every failure. **Add a check to `verify:ci` as before; it lands in the `static` slice unless `GROUP_OF` names it.** A red run now has several jobs: read which one failed with `gh run view <id>`
- One release at a time, shipped properly before starting the next
- All new features tagged FREE or PAID before building begins

### Completion claims (non-negotiable)

**Origin, because the rule is only credible with it.** On 2026-09-15 the founder asked that every invariant have a test or a written reason. The work shipped and was reported as *"0 unverified — all 107 principles accounted for."* Both halves of that sentence were true. Neither was the answer to the question. **107 principles is not 118 invariants**, and two days later 20 invariants turned out never to have been shown capable of failing — eleven of them cited as a principle's only enforcement, three of those injury guards. The limitation was already written, in English, in `principleCoverage.ts`'s own header. It went in a code comment and not in the summary to the founder. **A limitation understood well enough to document is understood well enough to say out loud.**

When reporting that an audit, sweep, or "make sure every X is covered" task is done:

1. **Count the population from the code**, never from memory, a doc, or a previous session's number. State the count and how it was derived.
2. **Name the noun actually worked on.** If the request said *invariants* and the deliverable covers *principles*, say so **before** reporting done — and say it at the start, when the target is chosen, not at the end.
3. **State the negative space.** Every completion claim carries one explicit line: *what this does not prove.*
4. **Falsify at least one item.** Show that a check believed green can be made to go red, and name which one and how.
5. **Reconcile the adjacent register.** If another file, test, baseline or doc tracks the same objects by a different measure, report both counts and explain any gap. Two registers with a human in between is how a green tick hides a hole.
6. **Leave a gate, not a note.** If the state can silently regress, the mechanical check ships in the same commit.
7. 🔴 **Do not write a claim you have not run.** Not in a comment, a commit message, a record or a reply. If you cannot point at the command that proves it, write *"not measured"* — which is a complete answer. **Every one of this repo's worst records was true-sounding and unrun**: a fix reported as working that was inert, a gate called falsified by a mutation that did not test it, an `ALL CLEAN` for a tree where it was not. ⚠️ **And write less, because the errors live in the prose**: one record per change, not the same measurement restated in five. `prose-ratio-check.py` refuses the volume; this rule is the half it cannot check.

⚠️ **A DECLARED REASON IS NOT A FIXED PROBLEM.** The debt-register pattern (`SWEEP-BASELINE-01`, the liveness baseline, `UNPROVEN_INVARIANT_COVERAGE_BASELINE`) makes debt visible and stops it growing. It does not make it shrink, and nothing in this repo schedules it. When a register's reason column is the answer, say how long the entry has been there.

## Development Approach — SLC (Non-Negotiable)

All development uses the **Simple, Lovable, Complete** model. No exceptions.

| Principle | Meaning |
|---|---|
| **Simple** | One job per change. Tight scope. Nothing beyond what was asked. |
| **Lovable** | Actually good quality. Matches the Runna/Planzy bar. References `ui-patterns.md`. Not half-baked. |
| **Complete** | Fully done. All states handled (loading, empty, error, edge cases). Nothing left hanging. |

SLC beats MVP. MVP ships minimal-but-unlovable. SLC ships smaller-but-actually-good.

### Prompt template for UI changes

```
Screen: [screen or component name]
Change: [what specifically is changing]
SLC:
  Simple — [one sentence: what this does and nothing else]
  Lovable — [what makes it feel good / which ui-patterns.md pattern applies]
  Complete — [states to handle: loading / empty / error / edge cases]
Trigger frontend-design skill.
```

---

## Monetisation Model

Zonna uses a **Hybrid Reverse Trial**: 14 days full access for all new users, then graceful downgrade to free tier. Upgrade prompts are triggered by user behaviour, never by a calendar date.

See `docs/canonical/monetisation-strategy.md` for the full model.

## Feature Tagging

| Tier | Includes |
|------|----------|
| FREE | Generic plans (5K/10K/HM, 8 & 12 week, rule-based engine; no enrichment; plan generation's one AI call for free runners is `generateFreeIntro`, awaited on a free runner's FIRST plan only, one Haiku line in `meta.plan_intro`, silent on failure), session display and tracking, formula-derived pace/HR targets, basic profile |
| PAID | AI plan generation, dynamic plan reshaping, Strava integration, AI coaching, confidence scoring, all personalised or intelligent features |

**All AI calls route through Next.js API routes only — never from the client.**

---

## Session Card Layout

Required hierarchy:
1. **TOP:** Run type · Zone · HR target(s) · Estimated pace bracket · Distance + duration
2. **MIDDLE:** Session description
3. **BOTTOM:** Why / coach notes

Global dist/duration toggle lives in the Me screen.
Per-session toggle in expanded card only — saves per session, updates collapsed card too.

---

## Documentation

### Doc System — Where Things Live

Three docs run the work pipeline. Keep them in sync:

| Doc | Job | When it changes |
|---|---|---|
| `docs/releases/roadmap.md` | **The unified plan.** Now / Next / Later × workstream (🏃 Product · 📣 GTM & Marketing · 🔁 Growth & Retention · ⚖️ Legal & Ops). One-liners + status + links. Start here for "what are we doing, in what order, across product *and* market?" | Horizon/status updated as items move; new workstream items added here + detailed in backlog |
| `docs/releases/backlog.md` | **What's left to ship — the detail bench.** Full specs, scope notes, SLC framing behind each roadmap item. ⚖️ **Every item carries a BOARD TAG** — see § Filing rule below. | Item added when scoped; item removed when shipped (moves to feature-registry) |
| `docs/canonical/ownership-map.md` | **Who rules on what** — the single owner of the ownership question across the Coaching Board, Design Board, SLT and founder, plus the seam rule. Nothing else restates it. | When a board's scope changes, in the same commit as the ruling |
| `docs/canonical/board-context-app-review.md` | **What the board must know before reviewing the APP** — what the website sitting established, what the app already is, the founder's own words, and the constraint that nothing has run on a device. Context, never doctrine. | When a sitting establishes something the next one should not rediscover |
| `docs/canonical/design-rulings.md` | **Every UI/UX decision already taken, and what may not be re-proposed.** The Design Board's mandatory settled-ground scan reads this before any seat speaks. | A row appended in the same commit as every Design Board ruling, including the DON'T SHIPs |
| `docs/canonical/feature-registry.md` | **What's been built + tier assignments.** Single source of truth for "does this exist? is it free or paid?" | New entry appended to "Shipped Features" table when a backlog item ships |
| `docs/build-log.md` | **What each ship taught.** Raw first-person learning notes (dev / product / AI-building / the honest bit), newest first. Not marketing — the weekly build-in-public content job adds the voice. | One entry appended to the top by `/ship`, every ship |

### ⚖️ Filing rule — every backlog item names its board (standing, 2026-09-22)

**Every item entering `backlog.md` carries a board tag, including items that need no board.**
Tag it when you FILE it, not when you pick it up: the tag is cheap while the item is being
written and expensive later, when the reader is mid-build and has already decided what it is.

| Tag | Means |
|---|---|
| 🏃 **COACHING BOARD** | Changes what the engine prescribes, or makes a claim about outcomes or physiology **on any surface, including marketing** (the W-03 precedent) |
| 🧭 **DESIGN BOARD** | Changes what the runner sees or does: layout, hierarchy, type, colour, motion, interaction, screen jobs, states, or a new screen / shared component / marketing section |
| 💼 **SLT** | FREE/PAID line, pricing, build cost, roadmap order |
| 👤 **FOUNDER** | Locked brand strings, voice and tone, positioning, anything carrying the personal brand or a partner's name |
| ⚙️ **NO BOARD** | Defect fix restoring documented intent, refactor with no behavioural or visible delta, tooling, infrastructure |

An item may carry more than one — then name the **order**: which board rules first, and on what.
The seam rule settles most of them: **design owns the encoding, coaching owns the meaning, the SLT
owns the price.** Full scope table: `docs/canonical/ownership-map.md`.

✅ **IT IS A GATE NOW (`BACKLOG-TAG-IN-HEADING-01`, 2026-11-08).** `npm run backlog:verify` § 4 fails
when an open item carries no board tag, and it is in `verify:ci`. For seven weeks this line read
*"this is a note, not a gate"* and it was right.

🔴 **THE COUNT WAS WRONG IN BOTH DIRECTIONS: filed as 23 untagged, the report said 9, the truth was
ONE.** Eight were artefacts of deriving an item's board from **the first line in the file that
CONTAINED its id — a mention, not a filing** (the `GTM-CHARITY-02` class, fourth instance). 🔴 **And
a second defect moved the NO BOARD set from 46 to 54:** the tally tested boards in a fixed order, so
*"⚙️ NO BOARD to measure; 🧭 DESIGN BOARD to place it"* was filed under whichever board the CODE
tested first. **The earliest glyph in the line wins** — it differs on 12 of 123 open items. The
derivation is owned by `open_item_boards` in `scripts/lib/open-items.sh`.

⚠️ **The gate is on the tag EXISTING, not on where it sits.** The rule asks for the heading; 18 of 23
items measured on 2026-10-05 stated their board in the BODY instead, and failing those would fire on
~20 correct decisions — which is how a gate gets switched off.

**The flow:** roadmap.md (plan) → backlog.md (spec) → ship → feature-registry.md (built) + build-log.md (learned). An open item lives in roadmap (as a line) + backlog (as detail); once shipped it lives only in feature-registry.

### 🔴 AN ITEM IS A SNAPSHOT OF THE CODE ON THE DAY IT WAS WRITTEN. RE-MEASURE BEFORE YOU PICK IT UP *(2026-10-01)*

**Measured across one wave of five: two items were filed on a premise that had stopped being
true, and a third had already been half-closed by a different ship.** All three errors ran in the
direction of making the work look bigger than it was.

| Item | What it said | What the code said |
|---|---|---|
| `BACK-HEADER-OWNER-01` | 13 sites, **five** title treatments | **four** hand-rolled titles, three treatments — `SUBPAGE-TYPE-SCALE-01` had converted eleven of them three days later and nobody came back to the item |
| `SHEET-ARIA-LABEL-01` | *"**four** sheets, and whether each passes a label is not asserted"*; routed to the Design Board because the copy is a voice decision | **eleven** call sites, ten runner-reachable, **every one already labelled.** The copy decision had been made on every surface; what was missing was the compiler. **Board tag removed** |
| `SITE-HEADER-EDGE-01` | two surfaces disagree about a pinned header | **they do not.** The reason was already ruled by the SLT, one section away from both implementations and written beside neither |

⚠️ **`backlog-touch.py` CANNOT CATCH THIS AND IS NOT AT FAULT.** It greps a commit's changed file
paths against file references in `backlog.md`, so it fires when a ship touches a file an open item
NAMES. `SUBPAGE-TYPE-SCALE-01` closed most of `BACK-HEADER-OWNER-01` while touching **different
files** — the item named the 13 back-arrow sites, the ship converted titles. **The hook covers the
case where you edit an item's own files; it cannot cover the case where someone fixes the item's
subject somewhere else.** `PUSH-UNITS-01` is the recorded precedent and this is its second form.

**So the first step of a build is a COUNT, not a read** — the `/build` skill's analysis block
already demands one, and the rule that makes it bite is: **when the item states a number, derive
that number again before planning against it, and say both figures.** Half of these turned into a
smaller, sharper build; one turned into a one-character type change plus a gate; one turned into a
DON'T SHIP. ⚠️ **It is cheap and it is not free:** re-measuring `BACK-HEADER-OWNER-01` cost about
twenty minutes and changed what got built.


> `docs/build-log.md` sits at `/docs/` root deliberately — `/docs/releases/` is excluded from the Claude-project sync, and the content job needs to read it.

> `docs/releases/launch-roadmap.md` is **superseded** (2026-06-03) — retained as the v1 App-Store-submission record only. Don't add forward work there.

**Mechanism:** the `/ship` skill performs the move atomically. After every `git commit`, the assistant checks whether anything shipped and invokes `/ship` if so. Hook in `.claude/settings.local.json` enforces the check.

### Other Canonical Truth

| Folder | Authority For |
|---|---|
| `docs/canonical/` | All domain rules — session types, plan schema, zone rules, coaching rules, **CoachingPrinciples (the constitution)**, **session catalogue**, feature registry, monetisation strategy, brand, UX principles |
| `docs/contracts/` | All API route and component prop contracts |
| `docs/architecture/` | Architectural decision records (ADRs) and architecture overview |
| `docs/releases/` | Backlog (what's left). Shipped record lives in `feature-registry.md`. |
| `docs/alignment/` | Brand-product alignment, redesign phase tracking |
| `docs/runbooks/` | **Step-by-step operational procedures you run by hand.** Start here for "how do I actually do X?" — e.g. `charity-codes.md` for giving a charity partner free access for its runners. |

**Before building any new feature**: check `docs/canonical/feature-registry.md` — every feature must be tagged FREE or PAID before implementation begins.

**When changing any API route or component prop interface**: update `docs/contracts/` in the same commit.

🔑 **AND THE COMPONENT REGISTER CARRIES TWO NUMBERS NOW, BECAUSE ONE COULD NOT TELL A PAYMENT FROM A DROP-OUT** (`CONTRACT-LEDGERCARD-01`, 2026-11-08). `audit-docs.sh` gates **`UNCONTRACTED_BASELINE`** (components with **≥2 importers** and no contract) *and* **`UNCONTRACTED_ANY_BASELINE`** (uncontracted at **any** importer count). ⚠️ **READ THE LIVE FIGURES FROM `audit-docs.sh`, NEVER FROM HERE** — this line published **50** and **72** until 2026-11-15, when the live values were **35** and **56** after three payments, and nothing compares the two. As of that date: 35 · 56, with 21 of the 56 below the ≥2 line and 0 at zero importers. **A component falling below the ≥2 line moves the first DOWN and leaves the second FLAT**, which is the signature a real payment does not have — three indistinguishable moves used to sit behind one figure. ⚠️ **Widening the ≥2 proxy was MEASURED AND DECLINED:** *"≥2 importers or named in a tier-tagged registry row"* takes it 50 → 66, and that second test is a loose grep matching a prose mention. 🥇 **Writing a contract is a code review** — W4's seven turned up a header comment that had been false since `--on-card-mute` landed, the only bare palette colour keyword in 376 files, and a prop that reaches the DOM through `...rest` and would read as *fictional* to the gate. 🔻 **And the ANY count immediately found `WaitlistForm.tsx` with ZERO importers** — no page renders it while its API route, Supabase table and deletion trigger are all live (`WAITLIST-UNREACHABLE-01`).

### References

- Architecture overview: `docs/architecture/architecture.md`
- Backlog: `docs/releases/backlog.md`
- Feature registry (FREE/PAID): `docs/canonical/feature-registry.md`
- Coaching constitution: `docs/canonical/CoachingPrinciples.md`
- Session catalogue: `docs/canonical/session-catalogue.md`
- ADRs: `docs/architecture/ADR-*.md`
  - ADR-001: design tokens (superseded for colours by ADR-007; principle retained)
  - ADR-002: JSON-first plan
  - ADR-003: free/paid gates
  - ADR-004: theme system (superseded by ADR-008)
  - ADR-005: subscription payments
  - ADR-006: hybrid generation pattern
  - ADR-007: Warm Slate palette
  - ADR-008: single light theme only
  - ADR-009: config-driven plan generation *(R23 rebuild)*
  - ADR-010: session catalogue *(R23 rebuild)*
  - ADR-011: data source doctrine — SOR by data type, source priority, no single external data dependency for paid value *(2026-05-30)*
  - ADR-012: reshape authority model — magnitude-calibrated confirmation; sub-threshold engine changes auto-apply silently, structural changes (day-of-week moves, session-type swaps, >15% trims, >15% week-volume changes) surface confirmation tiles *(2026-06-26, post-incident)*
  - ADR-013: plan lifecycle — post-race maintenance is its own plan object; race plan ends → archived as completed, maintenance becomes sole active plan; `week_n` keyed by `week.n` (not array position) *(2026-08-02)*
  - ADR-014: recalibration application model — a time-trial result rewrites forward paces only when **prompted + confirmed** (never silent, §69/ADR-012), via the existing `applyRecalibration` → `/api/recalibrate-zones` path, gated PAID (`dynamic_reshape_r20`); the time trial + honest copy stay FREE. Unblocks PV2-H / CD-13 wiring *(2026-08-06)*
  - ADR-015: display formatting & preference singularity — `lib/format.ts` is the sole owner of every time/distance/metric string; `formatDuration` locks the ≥60→hours rule (`45 min` / `1h 18`, never a bare `78m`); global + per-session unit/metric preference propagates everywhere incl. notifications (server reads `getUserDisplayPrefs`; per-session override moves localStorage → `session_metric_overrides` table). INV-FMT-001/002, INV-PREF-001 *(2026-08-10)*. **Amended 2026-09-11 (BUG-KIT-DECIMALS-01): the AI layer is a display surface.** A number handed to the model becomes user-facing the moment the model repeats it, and the prompt/card strings disagreed on **50.4% of prescribed session distances**. `lib/ai/prompts/promptFormat.ts → promptDistanceFormatters(units)` is the single owner for prompts: `fmtPlanned` (prescribed — delegates to `formatDistance`), `fmtRace` (iconic decimal), `fmtDist` (measured/analytical). The raw-precision path survives only where BOTH sides of a planned-vs-actual comparison need matching precision, or the model narrates a rounding artefact as a shortfall
  - ADR-017: coaching board authority model — a five-seat domain board (Hutchinson chairing, with Seiler, McMillan, Willy, Sims) rules on coaching **correctness** as the layer above principle/config/invariant; INCORRECT is a **veto** the SLT cannot overrule commercially; convening is hook-enforced, not remembered; every CORRECT ruling lands three artifacts in one commit; five-zone model pinned as canonical against Seiler's three-zone labels. INV-COACH-001…004 *(2026-08-15)*
  - ADR-018: session catalogue identity — a generated session stamps `catalogue_id` at construction; `catalogueRowFor()` is the single owner of the session→row join, with the label match retained as a legacy-only fallback. Fixes a live defect where **31% of quality sessions showed the runner no rep structure** (the display re-joined by label, and §22 renames race-pace sessions — a marathon time-goal plan lost 5 of 9). `INV-PLAN-CATALOGUE-LINK`. Blocking prerequisite for SC-08 *(2026-08-20)*
  - ADR-019: session structure v2 — a main set is blocks of steps (role/modality/terrain/length/target); targets name a **pace anchor, never a number**, and `mode` adds ceiling/floor. Closes the audit's 4-NO/2-PARTIAL/0-YES score on six prescribable shapes. `resolveMainSet()` is the single owner of shape+runner→concrete set; the result is stamped as `Session.derived_set`. **Additive: no row is migrated — a v2 row is prescription, so the first belongs to SC-09's board ruling.** `INV-PLAN-DERIVED-SET` *(2026-08-20)*
  - ADR-016: date-aware plan resolution & send-gating — `getSessionsForDate()` (was `getSessionForDate`, a list since ADR-025 Phase 1) is the canonical "real session on calendar date D?" resolver (returns `[]` before-start / after-end / gap / empty day, the list form of ADR-016's `null`); `isDateBeforePlan()` is the missing before-start guard. No scheduled send may fire without an active plan AND a real session for the target date (never fall back to `weeks[0]`). INV-TIME-001 *(2026-08-10)*
  - ADR-020: plan construction boundary — every week that reaches a runner is built and validated in one place. Foundation weeks used to be constructed a second time, ungoverned, in the browser (a D-08 duplicate-ownership violation) and prepended after `validatePlan()` had already run — two live defects shipped from weeks the validator couldn't see. `lib/plan/foundationCompose.ts → composePlanWithFoundation()` is now the single owner of `plan.weeks` mutation post-generation, called from `/api/generate-plan` (immediate) and `POST /api/generate-plan/foundation` (the deferred >28-day-gap decision, composes onto the existing plan without re-running generation or AI enrichment). `INV-PLAN-SINGLE-CONSTRUCTION` (architectural, not mechanically checked). *(2026-09-03)*
  - ADR-021: experience-gated quality onset — `computePhases` becomes **runner-aware** (the first per-runner phase-length decision). A demonstrably-ready runner (experienced intensity + intermediate+ structure + deep training age + `recent_quality_training: 'regular'` + NOT returning/fresh + **NO injury history**) gets a shorter still-all-easy base (base_pct 35→15, 2-week floor) so quality starts ~2 weeks sooner; §79 extended so intensity governs *timing*, not only hardness; zero injury-relevant tonnage (structural peak target unchanged). Beginners/returners/injured strictly unchanged. New FREE wizard input `recent_quality_training` (demonstrated tissue-readiness, not self-image). `INV-PLAN-EARLY-ONSET-GATED`. §89. *(2026-09-06)*
  - ADR-026: threshold is prescribed from its own pace anchor — the engine derives PACE from Daniels fractions of VO2max and HR from Karvonen fractions of HR reserve and **never converts between the two scales**, so for threshold work the two prescriptions describe different efforts (**29 runs at the prescribed pace spend 51% of time above the prescribed ceiling**, peaks 13 bpm over). `computeZones` can express only FOUR bands and **nine threshold/tempo catalogue rows share one of them**; the threshold floor IS the easy ceiling by construction (`z2Top` = `z3Low`). The band becomes a function of the `T` anchor and the zone label is read off the table from the result, extending §84 Am. 1's *"label derived from target"* one step back. ⚠️ **ACCEPTED WITH CONDITIONS, NOT BUILT** — the new threshold floor sits above the interval floor because `z4Low` IS `z3Top`, beginners are excluded pending §24b (**13 of 25 beginner plans carry threshold work, lowest VDOT 16.2**), and `INV-PLAN-PACE-ZONE-COHERENT` must be amended in the same commit or the release goes red. 🔴 **The brief's own remedy was rejected on measurement**: a zone per session type maps Daniels' easy band to 55–72% HRR, raising the easy ceiling into the grey zone — a §12 breach *(2026-11-16)*
  - ADR-023: design board authority model — a five-seat design board (Zhuo chairing, with Silvanto, Sierra, Wroblewski, Collins) rules on UI and UX as the layer between build and the SLT. **No veto over the SLT** (unlike coaching correctness), though Silvanto's seat holds a scoped veto *within* the board on palette or type regression against a documented rule: a ruling binds build, the SLT may overturn it on commercial grounds, and **the overturn is recorded** in `design-rulings.md` so a pattern of design losing to cost is visible. Convening is hook-enforced on both tool paths, and a **new screen, shared component or marketing section is a hard trigger** because there is no pattern for a thing that does not exist yet. Three artifacts per SHIP: pattern + token/constant + a mechanical check made to go red. INV-DESIGN-001…005 *(2026-09-22)*
  - ADR-022: delivered volume ceiling — the load rules (§2/§3/§12) were enforced on the internal volume CURVE, but the runner sees `sumWeeklyKm(placed sessions)`, which diverged above it (deload inversions 12.8%, injury bouncebacks ≥ pre-deload 18.8%). For injury (knee/shin) runners the delivered week now tracks the ceiling via three levers — deload re-anchored to 70% of the POST-CAP prior week, the injury peak week yields its 2nd quality to §12, easy runs trim while the §52 long run never does — plus an injury+beginner+ultra→maintenance trigger. Injury-scoped; healthy divergence stays §52's. Residual is honest (`warn` invariants, §34). §90 *(2026-09-06)*
- Tier resolution: `lib/trial.ts → resolveTier(inputs, now)` is the **single owner** of the order `admin → active subscription → charity grant → trial → free`, and returns `{ tier, reason }`. `getUserTier` fetches the four rows and calls it; `DashboardClient` does the same on the client (it cannot use a service-role function); the tests test IT, not a copy. Before this the order existed **three** times — server, an OR-chain in `DashboardClient`, and a private `resolve()` inside `tierResolution.test.ts` — so the test asserted its own copy and could not catch either producer drifting, the same flaw as `deloadCadence.test.ts`. D-16 (no parallel semantics) had a warning comment and no mechanism. **`reason` is not decoration:** a lapsed trial and a lapsed grant both resolve to `free`, so the tier alone cannot answer "what do we say when it ends?", which is how a comped charity runner was told "14 days done" (TIER-OWNER-01, 2026-09-11)
- Trial emails: `decideTrialEmails` takes a REQUIRED access argument (tier + "has ever held a charity grant"). Required, not optional, because the dangerous default is *send* — the compiler makes each call site answer. `app/api/email/send-trial` had no tier check at all and mailed **"3 days left."** / **"Trial ends today"** to comped runners and to people who had already subscribed
- Session distance: `lib/plan/sessionDistance.ts → sessionKm(session, easyMinPerKm)` is the **single owner** of "how far is this session", with `sessionKmSelfPaced()` for callers that hold a `Session` but no `PaceGuide` (the validator, `cohortShape`, `reshapeMagnitude`). **A session is anchored EITHER by distance OR by duration, and beginners get duration-anchored plans** — `duration_mins` set, `distance_km` null, on **95.8% of their sessions against 0% for intermediate and experienced**. The engine always knew this (`sumWeeklyKm` read `distance_km ?? duration_mins / minPerKmEasy`) but wrote the expression out by hand in six places, while a second, incompatible answer — **`distance_km ?? 0`** — was written out in fourteen more. `?? 0` is not a safe default: it asserts "this session covered no ground". Four measured defects came from it, and they were **not** false alarms but SILENT PASSES — the injury-cap, weekly-increase, peak-alternation and foundation-block checks simply never ran for beginners, and ADR-012's >15% structural-change threshold was unreachable for them, so a beginner's session could be reshaped silently where an experienced runner's surfaced a confirmation tile. **A caller with no pace gets `null`, never 0.** Reachability is measured, not assumed: quality sessions are never duration-anchored, so the sites comparing quality km were deliberately left alone (SESSION-KM-01/02, 2026-09-11)
- Deload cadence + placement: `lib/plan/deloadCadence.ts` is the **single owner** — `isDeloadWeek()` (is week N on the cadence, §3) and `computeDeloadWeeks()` (where they actually land, §87). The expression `weekN % recoveryFreq === 0` previously existed in **five** independent places in `ruleEngine.ts` and they agreed only by accident of surrounding control flow; changing two of them made the volume curve and the week badge disagree. `deloadCadence.test.ts` fails if any producer outside that module computes the cadence — `invariants.ts` is deliberately exempt, since a checker that shares the producer's predicate cannot catch the producer being wrong (DELOAD-OWNER-01, 2026-09-04)
- One-shot frame release: `lib/ui/rafRelease.ts → releaseOnNextFrame(release, timers?)` is the **single owner** of "do this on the next frame, and do it even if there is never a next frame". **`requestAnimationFrame` does not fire while `document.hidden`**, so a one-shot rAF used to RELEASE a state leaves that state stuck for as long as the document stays hidden — and both live uses were a stuck state the runner can see: `Sheet` left `shown` false, so the panel sat at `translateY(100%)` **while the scrim was up and the body scroll-locked** (the app looks broken and cannot be scrolled out of), and `WheelPicker` latched `suppress.current` TRUE, so `onScroll` early-returned on every event and **the wheel stopped responding at all**. ⚠️ **Both self-heal on return**, which is why they stayed filed: pending callbacks fire on visibility, so the broken window is the one nobody is looking at — and it is the window this repo's verification pane lives in permanently, which is why four successive attempts on `/sheet-preview` reported a sheet that had not opened. **Two components had it independently, which is the definition of a missing owner.** rAF races a declared `RAF_FALLBACK_MS = 50`, releases **at most once** (a document becoming visible at the wrong moment runs the queued rAF right after the timeout), and cancel disarms both handles. ⚠️ **`TrendCard` is EXEMPT BY NAME** — a recursive rAF tick driving a count-up is a LOOP, not a release; a loop that has not started is a value that has not moved, and it resumes correctly on visibility. ⚠️ **The gate is BEHAVIOURAL with injected timers, because `vitest.config.ts` is `environment: 'node'`** with no jsdom: a source assertion was the only alternative and **a source assertion passes on a comment** (SHEET-RAF-FALLBACK-01, 2026-10-01)
- Anthropic calls: `lib/ai/callAnthropic.ts` is the **single owner** of every call to the model, and `lib/ai/surfaces.ts` the single vocabulary naming them (shared with `AI_ROUTE_LIMITS`). There were **fourteen** hand-written copies of the same POST — same URL, same `anthropic-version`, same `content?.[0]?.text`, same `if (res.ok)` / silent-catch — agreeing only by accident. **The duplication was not merely untidy: it was the reason both AI ops items had been scoped down to "just the two or three highest-traffic routes".** That reduction only makes sense while there are fourteen places to edit; with one owner all fourteen are instrumented and so is the fifteenth. Every call records `ai_call` (real token counts + an estimated cost) or `ai_call_failed`; `GET /api/ops/ai-spend` reads them. **Silent degradation is unchanged and deliberate (ADR-006)** — what changed is that it leaves a trace. `noRawAnthropicCalls.test.ts` fails the build if any file outside the owner names `api.anthropic.com`. ⚠️ **The tokens are measured; the dollars are not** — `lib/ai/pricing.ts` is a hand-copied price list, and an unpriced model reports `null`, never `0` (OPS-AI-OWNER-01, 2026-09-20)
- **Brand authority (positioning, audience, competitors, voice, visual)**: `docs/canonical/brand.md` — the single prose source of truth
- Brand alignment (v1 launch record — superseded as authority by `brand.md`): `docs/alignment/brand-product-alignment.md`
- Phase 4 decisions log: `docs/alignment/phase-4-decisions.md`
- Phase 4 blockers log: `docs/alignment/phase-4-blockers.md`
- Brand copy registry (surface map + divergences; exact values live in `lib/brand.ts`): `docs/canonical/brand-copy-alignment.md`
- UX principles: `docs/canonical/ux-principles.md`
- Screen architecture (one job per screen, what belongs where): `docs/canonical/screen-architecture.md`

---

## Available Skills

### `build` — THE STANDARD BUILD PROCEDURE
**Fires automatically** via `.claude/hooks/build-trigger.py` on a `UserPromptSubmit` that asks for a build (*"let's build"*, *"build phase"*, *"implement this"*). Founder's standing instruction, 2026-09-22: **this procedure is not to be re-typed each time.**

**Role:** senior application developer, 20 years, full knowledge of the app, site, patterns and design principles, with architect authority to agree or refuse a new pattern.

**Why this exists:** every other hook fires either the instant a file is edited or the instant a commit lands. Both are *reactive*. `UserPromptSubmit` was the only empty slot and the only one that fires **before a decision** — which is where an analysis phase has to live.

| Phase | |
|---|---|
| **0. Name the input** | backlog item · board ruling · RCA · design · founder instruction. **No named input, no build** |
| **1. Analysis → a WRITTEN BLOCK** | settled ground · reuse before writing · 🔴 **consumer check across APP AND WEBSITE** · upstream/downstream · board routing **now, not when a guard fires** · new pattern agreed · risks → mitigation |
| **2. Build** | SLC, all states · testable or documented as not · regression-test the consumers · **falsify every new check** |
| **3. Land** | commit with the item in the **subject's scope** · read the post-commit hooks · `/ship` → feature-registry row + build-log entry |

**How the pieces sequence** (so nothing has to be remembered):
- `/zona-debug` runs **before** `/build` and produces the RCA. Never inside it.
- `frontend-design` runs **standalone** *and* is invoked **inside** `/build` for UI craft.
- `zona-architectural-principles` is consulted during analysis.
- `/coaching-board`, `/design-board`, `/slt-review` are routed during analysis.
- `/ship` terminates it.

⚠️ **The guards fire on the FILE, which is too late.** A coaching or design question that never touches a doctrine file will not trip a hook. **Analysis is where routing happens.**

### `zona-architectural-principles`
Load when:
- making architectural decisions
- refactoring core systems
- defining data contracts or APIs
- reviewing for correctness or long-term maintainability
- any question of "is this allowed", "should I", "does this violate"

Do NOT load for:
- simple feature builds
- UI tweaks
- early prototyping

### `frontend-design`
Trigger with `/frontend-design` for ALL UI work — screens, components, layouts.
This skill biases output toward high-quality, non-generic design.
Use the prompt template in `docs/canonical/ui-patterns.md` alongside it.

### `zona-debug`
Trigger with `/zona-debug` (or automatically on bug language) for **any** bug analysis, investigation, RCA, or fix. One pipeline, every time — only the symptoms change.

**Describe the bug in a sentence** — no template to remember. The skill restates it as the structured grid (symptom / surfaces / expected / actual / repro / since / hint), marking assumptions so a wrong read is corrected in one line, then runs: **triage → is it still real → which side is correct → localise → RCA → fix options + blast radius → governance routing → exit criteria.**

Why it's Zonna-specific rather than generic debugging advice:
- **Almost none of this app's bugs are crashes — they're silent.** The skill carries a catalogue of the ten real classes (unapplied migration, silent fallback, unchecked `res.ok`, wrong Supabase client on native, label-based classification, parallel classifier drift, `cap sync` config wipe, two-writer split, shadowed identifier, claim/computation mismatch).
- **Localisation uses the singularity doctrine as a diagnostic asset** — start at the single owner, enumerate the only mechanisms that produce the wrong output, grep those.
- **Ground truth without reproduction** — reduce to the pure `lib/` function and assert, when auth/device blocks the UI.
- **Blast radius is mandatory** — eight dimensions, each named or explicitly "none".
- **Governance default is neither board.** A defect fix restoring documented intent is exempt from the Coaching Board; only a fix that changes *new* prescription convenes it.

New silent-failure classes get added to the catalogue in the same commit as the incident write-up (`docs/incidents/TEMPLATE.md`). That loop is what stops it decaying.

Backstop: `.claude/hooks/fix-test-check.py` flags a `fix:` commit that changed source but no tests.

### `coaching-board`
**Fires automatically** via `.claude/hooks/coaching-guard.py` on any edit to a coaching-doctrine file — you should not need to remember it. Can also be invoked directly with `/coaching-board [change]`.

Six domain seats rule on whether a coaching change is **correct** (not whether to build it — that's the SLT):
- **Alex Hutchinson** (chair) — performance science. Is it defensible to an experienced runner?
- **Stephen Seiler** — intensity distribution. Is the distribution real, and does it hold for a four-hour-a-week runner rather than an elite?
- **Greg McMillan** — practical coaching. Does it survive contact with a real amateur's week?
- **Rich Willy** — injury and load. What's the injury vector? Does tissue tolerance keep up with fitness?
- **Stacy Sims** — female physiology. Does it hold for the women using it, or was it derived from male subjects?
- **Richard Blagrove** *(appointed 2026-10-16, strength domain only)* — strength & conditioning. Does it follow the endurance-runner evidence, and help the running rather than compete with it? (`STRENGTH-ENGINE-01`, ADR-024)

Output is not prose — every CORRECT ruling produces three artifacts in one commit: principle §, config constant, verifier invariant. Includes a mandatory conflict scan naming which of the 80 existing principles a change touches or contradicts. Full authority model: ADR-017.

Do NOT load for: display/formatting changes (ADR-015), coaching *copy* and voice (that's brand), or defect fixes restoring documented intent.

### `design-board`
**Fires automatically** via `.claude/hooks/design-guard.py` on any edit to a design-doctrine file, and on any new screen, shared component or marketing section. Can also be invoked directly with `/design-board [change]`.

Five seats rule on whether a UI/UX change is **right for the person using it** (not whether it is coaching-correct, and not whether to fund it):
- **Julie Zhuo** (chair) — product design judgement. Is this a decision or a preference, and what is it for?
- **Miklu Silvanto** (CDO ŌURA, ex-Apple ID) — craft and legibility. Does the screen show what matters **now** before what matters **over time**? Depth via progressive disclosure, never density. ⛔ **Holds a scoped VETO on palette or type regression against `brand.md`** — narrow by construction, and he must name the rule being regressed or the chair refuses it.
- **Kathy Sierra** — the customer. Is the *runner* getting better, or is the *app* getting more engaging?
- **Luke Wroblewski** — interaction and input. What is it actually like to use, on a phone, one-handed?
- **Brian Collins** (COLLINS) — structure and brand challenge. Separates *quiet because it's right* from *quiet because it's safe*, and **collapses taxonomies**: too many session types, phases or tabs? Can challenge anything including the veto; **cannot override it**. 📌 First assignment: **CD-1**.

The **settled-ground scan against `design-rulings.md` is mandatory and runs before any seat speaks.** Every SHIP ruling produces three artifacts in one commit (pattern, token/constant, mechanical check) plus a register row. Rules on measurements where measurements exist, and names the surface and the method. Full authority model: ADR-023.

Do NOT load for: what the engine prescribes (Coaching Board), claims about outcomes or physiology (Coaching Board), tier/pricing/roadmap order (SLT), copy **tone** (that is `brand.md`), or a defect fix restoring a documented pattern.

### `slt-review`
Trigger with `/slt-review [item]` when deciding what to build next — specifically when pulling an item from the backlog into active development.

Five board members review the item from distinct lenses:
- **Rory Sutherland** — behavioural economics. Will the feature solve the real problem or just the rational one?
- **Jason Fried** — sustainable growth. Does this earn its place in the paid proposition without manipulation?
- **Alex Hutchinson** — performance science. Is the coaching correct and defensible to experienced runners?
- **Wendy Wood** — habit science. Does this actually change behaviour or just create the feeling of it?
- **Julie Zhuo** — design judgement. Is this a decision or a preference, and what will the runner experience? **Also chairs the Design Board** and carries its escalations up (ADR-023).

⚠️ **Des Traynor's commercial seat was stood down 2026-09-22 and is recallable, not deleted.** No seat now asks *"what happens to churn if we don't build this, and to conversion if we do?"* — Fried kills surface area, he does not price it. **Recall trigger:** any of revenue, a measurable trial-to-paid rate, a redeemed-code funnel, or meaningful installs. Until then his own standing objection stands: *"what is the traffic?"*

The review gate: **before a backlog item moves to active build.** Not a post-build review.

Every review outputs: tier tag (FREE/PAID), board responses, conflicts between members, a recommendation, and a MUST/NEVER compliance check.

Do NOT load for:
- Simple bug fixes or technical tasks
- UI work (use `frontend-design` instead)
- Architectural decisions (use `zona-architectural-principles` instead)

---

## UI Testing

Use agent-browser for all UI smoke tests and journey tests.
agent-browser launches a headless Chromium session and can interact with the running Vercel preview or localhost:3000.
Always run journey tests before marking a release done.
