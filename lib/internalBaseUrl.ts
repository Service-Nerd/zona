import { resolveSiteUrl, hasExplicitSiteUrl } from '@/lib/marketing/siteMeta'

/**
 * ADR027-B7-BASEURL-OUT — THE SERVER-TO-SERVER BASE IS INFRASTRUCTURE, AND THE ENGINE
 * DOES NOT OWN ONE.
 *
 * 🎯 WHY THIS FILE EXISTS. This function spent its life inside
 * `lib/coaching/autoAnalyse.ts` (now `lib/analysis/`), which put it inside ADR-027's engine boundary
 * (`ENGINE_DIRS` is `lib/plan`, `lib/coaching`, `lib/engine`). Two API routes imported
 * NOTHING ELSE from the engine — `push/send-weekly-report` and `strava/link-activity`
 * each took this one symbol — so on every count of the engine's consumer surface they
 * read as engine consumers while needing no coaching logic at all. 📐 Measured: 1 deep
 * engine module each, and 0 after this move.
 *
 * 🔑 THE DECISION IS THE SAME ONE MADE THREE TIMES ALREADY, which is why it needed no
 * board: `fetchWeeklyLoad` left for `lib/supabase/` because a database read is the
 * caller's (`ENGINE-DB-REACH-WEEKLYLOAD-OUT`), the tier gates left for
 * `lib/featureAccess.ts` because what a tier buys is the route boundary's
 * (`ENGINE-TIER-GATE-PLACEMENT-01`, ADR-003), and the ledger adapter left for
 * `lib/supabase/` because mapping rows to an integer is a schema concern
 * (`ADR027-B7-LEDGER-OUT`). **An app's own hostname is none of the engine's business.**
 *
 * ⚠️ IT COMPOSES THE SITE-URL OWNER RATHER THAN REPEATING IT, and that closes two holes
 * the old copy had. The previous body was
 * `process.env.NEXT_PUBLIC_APP_URL ?? (VERCEL ? 'https://www.zonna.run' : localhost)` —
 * a bare `??`, no trim, no trailing-slash strip. CLAUDE.md states the first in as many
 * words: *"A value of `''` is worse than absent — `??` does not fall back on an empty
 * string"*, which is the defect `SITE-META-01` was written to repair for the metadata
 * surfaces and which this file was never brought into. 🔻 **Latent, not live:**
 * `NEXT_PUBLIC_APP_URL` is deliberately unset (GTM-SITE-01), so `??` fired correctly in
 * production; the hazard is that CLAUDE.md explicitly contemplates re-adding the
 * variable, and an empty or trailing-slashed value would have broken this caller while
 * the twelve metadata surfaces stayed right.
 *
 * 🔻 `SITE-URL-COPIES-01` — the owner's own docblock claims the expression is *"stated
 * once"* and it is hand-written in twenty more files. This brick fixes the one copy it
 * touches and files the rest rather than widening into a marketing-wide sweep.
 */

/** Local dev has no Vercel environment, and an absolute `www` URL there would hit production. */
const LOCAL_DEV_BASE = 'http://localhost:3000'

/**
 * The base URL for this deployment calling its own API routes — the hop from
 * HealthKit ingest and the Strava webhook to `/api/analyse-run`, and from the Sunday
 * cron to `/api/weekly-report`.
 *
 * ⚠️ NOT `VERCEL_URL`, and the reason is a measured outage: the per-deployment host
 * carries Vercel Deployment Protection and is not the canonical host, so after
 * `GTM-SITE-01` removed `NEXT_PUBLIC_APP_URL` every internal hop resolved to a
 * protected URL and **silently degraded no-app run-analysis on both ingest paths from
 * 2026-09-10** (`docs/incidents/2026-09-13-strava-webhook-no-app-link.md`). The callers'
 * `catch` only `console.warn`s, so nothing said so.
 *
 * ⚠️ AND THE GATE IS NARROWER THAN "SINGLE OWNER", which this comment claimed until code
 * review measured it. `aiRouteHopCeiling.test.ts`'s last arm matches ONE shape — a literal
 * ``VERCEL_URL ? `https://`` under `app/` or `lib/` — so it forbids the hand-built form that
 * caused the outage and nothing else. `app/api/checkout/route.ts` reads
 * `NEXT_PUBLIC_APP_URL` directly and is not flagged by it, correctly, because that is a
 * different question: `SITE-URL-COPIES-01` tracks the nineteen files that still spell the
 * site's URL out by hand. **What is gated is the regression; what is not gated is the
 * general rule.**
 *
 * Resolution order: an explicitly set site URL wins; otherwise any Vercel environment
 * gets the committed canonical; otherwise local dev gets localhost.
 */
export function getInternalBaseUrl(): string {
  if (hasExplicitSiteUrl() || process.env.VERCEL) return resolveSiteUrl()
  return LOCAL_DEV_BASE
}
