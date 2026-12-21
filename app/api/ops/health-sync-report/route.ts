import { NextRequest, NextResponse } from 'next/server'
import { getUserFromRequest } from '@/lib/supabase/getUserFromRequest'
import { recordOpsEvent } from '@/lib/ops/recordOpsEvent'
import { SYNC_TRIGGERS, type SyncTrigger } from '@/lib/health/syncTrigger'

// POST /api/ops/health-sync-report — HEALTH-SYNC-OBS-01.
//
// `syncRecentWorkouts` runs in the browser (Capacitor webview), so it cannot
// call `recordOpsEvent` (service-role, server-only). It posts its sweep result
// here and this bearer-authed route records the event via the service role.
// Same shape as `/api/ops/onboarding-event`, for the same reason.
//
// A sweep that found NOTHING is the whole point: the 17 silent days produced no
// ingest request at all, so only the client can report that it looked. See the
// `health_sync_swept` comment in `lib/ops/recordOpsEvent.ts`.
//
// The user id comes from the verified bearer token, never from the body. The
// EVENT KIND is hardcoded here for the same reason: a client that could name
// its own kind could write anything into the ledger `/api/ops/ai-spend` reads.

interface Body {
  /** HK-SYNC-TRIGGER-01 — what started the sweep, and whether the page was hidden (a background wake). */
  trigger?: unknown
  appState?: unknown
  workoutsFound?: number
  posted?: number
  failed?: number
  /** RUN-UNMATCHED-RESEND-STORM-01 — runs not reposted because they were posted unchanged recently. */
  unchanged?: number
  lookbackFrom?: string
  error?: string
  /** HK-INGEST-REASON-01 — per-workout rejection reasons, deduplicated with counts. */
  failures?: string
  /** HK-BG-AUTH-401-01 — this runner's syncs skipped for want of a session since the last accepted report. */
  skippedNoSession?: number
  skippedRefreshFailed?: number
  skippedRefused?: number
  /** HR-RETRY-SILENT-01 — why a heart-rate retry found nothing. A retry report, NOT a sweep: it is recorded alone. */
  hrRetry?: { result?: unknown; age_hours?: unknown; message?: unknown }
}

/** A client-supplied count is only trusted as a bounded non-negative integer. */
function count(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(Math.floor(v), 10_000) : null
}

export async function POST(req: NextRequest) {
  const user = await getUserFromRequest(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  let body: Body = {}
  try { body = (await req.json()) as Body } catch { /* empty body is fine */ }

  // HR-RETRY-SILENT-01 — a retry report carries its own hardcoded kind and never a sweep row. The result is an
  // allow-listed word and the age a bounded integer; the message is truncated text. No run id is accepted.
  if (body.hrRetry && typeof body.hrRetry === 'object') {
    const r = body.hrRetry
    const result = r.result === 'empty' || r.result === 'error' ? r.result : null
    // Telemetry never fails the path it monitors: an unrecognised result is dropped, not rejected.
    if (!result) return NextResponse.json({ ok: true })
    await recordOpsEvent('health_hr_retry', {
      result,
      age_hours: count(r.age_hours),
      message:   result === 'error' && typeof r.message === 'string' ? r.message.slice(0, 200) : null,
    }, user.id)
    return NextResponse.json({ ok: true })
  }

  await recordOpsEvent(
    'health_sync_swept',
    {
      trigger:        SYNC_TRIGGERS.includes(body.trigger as SyncTrigger) ? body.trigger : null,
      app_state:      body.appState === 'visible' || body.appState === 'hidden' ? body.appState : null,
      workouts_found: count(body.workoutsFound),
      posted:         count(body.posted),
      failed:         count(body.failed),
      unchanged:      count(body.unchanged),
      lookback_from:  typeof body.lookbackFrom === 'string' ? body.lookbackFrom.slice(0, 40) : null,
      error:          typeof body.error === 'string' ? body.error.slice(0, 500) : null,
      // HK-INGEST-REASON-01 — DISTINCT FROM `error`, and the distinction is the point.
      // `error` means the sweep THREW (the plugin query failed). `failures` means
      // individual workouts were REJECTED while the sweep itself ran fine — the case
      // that read `failed: 1, error: null` and was undiagnosable for exactly that reason.
      failures:       typeof body.failures === 'string' ? body.failures.slice(0, 500) : null,
      // This client always sends a count (0 included); null means an older client or a value that is not a count.
      skipped_no_session: count(body.skippedNoSession),
      skipped_refresh_failed: count(body.skippedRefreshFailed),
      skipped_refused: count(body.skippedRefused),
    },
    user.id,
  )

  return NextResponse.json({ ok: true })
}
