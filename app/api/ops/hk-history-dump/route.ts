import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { getUserFromRequest } from '@/lib/supabase/getUserFromRequest'
import { recordOpsEvent } from '@/lib/ops/recordOpsEvent'

// HK-HISTORY-DUMP-01 — TEMPORARY, ADMIN ONLY. Delete with `lib/health/historyDump.ts`.
//
// The founder asked for their own Apple Health runs from earlier years, which the sync never
// reads (14-day window). Apple Health lives on the phone, so the client reads it and posts a
// summary here; this route stores it as one ops event and writes nothing else. It never
// touches `strava_activities`, plans or completions.
//
// GET  → `{ wanted }`: true only for an admin with no dump recorded yet, so no other runner's
//        phone ever queries its history.
// POST → records the rows. Admin only; the user id comes from the bearer token.
//
// ⚠️ ops_events is SET NULL on account deletion, so this row would outlive the account. It is
// therefore deleted by hand straight after the export is taken, and the route is removed with it.

function service() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
}

async function isAdmin(userId: string): Promise<boolean> {
  const { data } = await service().from('user_settings').select('is_admin').eq('id', userId).maybeSingle()
  return data?.is_admin === true
}

export async function GET(req: NextRequest) {
  const user = await getUserFromRequest(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!(await isAdmin(user.id))) return NextResponse.json({ wanted: false })
  const n = await storedDumps(user.id)
  // An unreadable count is a 500, never `wanted: false`: the client takes false as final.
  if (n === null) return NextResponse.json({ error: 'count failed' }, { status: 500 })
  return NextResponse.json({ wanted: n === 0 })
}

async function storedDumps(userId: string): Promise<number | null> {
  const { count, error } = await service().from('ops_events')
    .select('id', { count: 'exact', head: true }).eq('kind', 'hk_history_dump').eq('user_id', userId)
  return error ? null : (count ?? 0)
}

function num(v: unknown, max: number): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? Math.round(v * 1000) / 1000 : null
}
function str(v: unknown, len: number): string | null {
  return typeof v === 'string' ? v.slice(0, len) : null
}
function hist(v: unknown): Record<string, number> | null {
  if (!v || typeof v !== 'object') return null
  const out: Record<string, number> = {}
  for (const [k, n] of Object.entries(v as Record<string, unknown>).slice(0, 60)) {
    const c = num(n, 100_000)
    if (/^\d{2,3}$/.test(k) && c != null) out[k] = c
  }
  return out
}

export async function POST(req: NextRequest) {
  const user = await getUserFromRequest(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!(await isAdmin(user.id))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  let body: { from?: unknown; to?: unknown; runs?: unknown; days?: unknown; failure?: Record<string, unknown> } = {}
  try { body = await req.json() } catch { /* fall through to the shape check */ }

  // A failed read on the phone reports why, as telemetry. Bounded fields only.
  if (body.failure && typeof body.failure === 'object') {
    const f = body.failure
    await recordOpsEvent('hk_history_dump_failed', {
      stage: str(f.stage, 20), message: str(f.message, 300),
      runs: num(f.runs, 10_000), with_hr: num(f.with_hr, 10_000), hr_errors: num(f.hr_errors, 10_000), days: num(f.days, 10_000),
    }, user.id)
    return NextResponse.json({ ok: true })
  }
  if (!Array.isArray(body.runs) || !Array.isArray(body.days)) return NextResponse.json({ error: 'runs and days required' }, { status: 400 })

  const runs = body.runs.slice(0, 3000).map((r: Record<string, unknown>) => ({
    id: str(r?.id, 64), start: str(r?.start, 40), end: str(r?.end, 40),
    km: num(r?.km, 500), min: num(r?.min, 2000),
    avg_hr: num(r?.avg_hr, 250), max_hr: num(r?.max_hr, 250), hr_hist: hist(r?.hr_hist),
    kcal: num(r?.kcal, 20_000), source: str(r?.source, 80),
  }))
  const days = body.days.slice(0, 2000).map((d: Record<string, unknown>) => ({
    date: str(d?.date, 10), rhr: num(d?.rhr, 250), hrv: num(d?.hrv, 500), sleep_h: num(d?.sleep_h, 24),
  }))
  // An export with no heart rate on any run is a device without HealthKit access: never store it,
  // or it would block the real one with a 409.
  if (!runs.some(r => r.avg_hr != null)) return NextResponse.json({ error: 'no heart-rate data' }, { status: 422 })
  const n = await storedDumps(user.id)
  if (n === null) return NextResponse.json({ error: 'count failed' }, { status: 500 })
  if (n > 0) return NextResponse.json({ error: 'already stored' }, { status: 409 })
  // Inserted directly, NOT via recordOpsEvent: that helper never throws, so a failed write would
  // answer 200, the client would mark itself done and the export would be lost with no trace.
  const { error } = await service().from('ops_events').insert({
    kind: 'hk_history_dump', user_id: user.id,
    detail: { from: str(body.from, 40), to: str(body.to, 40), runs, days },
  })
  if (error) return NextResponse.json({ error: 'store failed' }, { status: 500 })
  return NextResponse.json({ ok: true, runs: runs.length, days: days.length })
}
