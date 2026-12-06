// FREE — infrastructure. BROWSER-PLAN-WRITES-01 (ARCH-ENG-016): the browser's one door to `plan_json`.
//
// "One writer, on the server. The browser never writes `plan_json`." The dashboard used to call
// `savePlanForUser` with the browser's Supabase client from eight flows. It now posts here, and the
// write runs on the server through the same single writer (validate, archive, persist).
//
// The compare-and-set is OBSERVE-ONLY, as on every other path (founder, 2026-11-30: "Leave it as
// is"): a mismatch records `plan_save_conflict` and still writes. The browser sends the version of
// the plan its change was derived from when it holds one; when it does not (its plan came from a
// path that returns no version), the write says so rather than guessing.
//
// Returns the version this write stored, so the browser's next save can be checked.
import { NextRequest, NextResponse } from 'next/server'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { getUserFromRequest } from '@/lib/supabase/getUserFromRequest'
import { savePlanForUser } from '@/lib/plan'
import { BROWSER_PLAN_SAVE_FLOWS, type BrowserPlanSaveFlow } from '@/lib/supabase/browserPlanSaveFlows'
import type { Plan } from '@/types/plan'

function isPlanShaped(p: unknown): p is Plan {
  if (!p || typeof p !== 'object') return false
  const o = p as { weeks?: unknown; meta?: unknown }
  return Array.isArray(o.weeks) && !!o.meta && typeof o.meta === 'object'
}

export async function POST(req: NextRequest) {
  const user = await getUserFromRequest(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  let body: { plan?: unknown; expect_version?: unknown; flow?: unknown }
  try { body = await req.json() } catch { return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 }) }

  const { plan, expect_version, flow } = body
  if (!isPlanShaped(plan)) return NextResponse.json({ error: 'plan required' }, { status: 422 })
  if (typeof flow !== 'string' || !(BROWSER_PLAN_SAVE_FLOWS as readonly string[]).includes(flow)) {
    return NextResponse.json({ error: 'unknown flow' }, { status: 422 })
  }
  const expected = typeof expect_version === 'string' && expect_version.length > 0 ? expect_version : null

  const supabase = createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  )

  let version: string
  try {
    version = await savePlanForUser(user.id, plan, supabase, expected
      ? { expect_version: expected }
      : { unchecked: `browser ${flow as BrowserPlanSaveFlow}: the dashboard's plan came from a path that returns no version, so there is nothing to compare` })
  } catch (err) {
    console.error('[plan/save] write failed', err)
    return NextResponse.json({ error: 'Could not save your plan' }, { status: 500 })
  }

  // The version THIS write stored, from the writer itself. A re-read here could return a later
  // writer's version and hide a lost update on the browser's next save.
  return NextResponse.json({ ok: true, version })
}
