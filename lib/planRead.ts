import type { SupabaseClient } from '@supabase/supabase-js'
import type { Plan } from '@/types/plan'

/**
 * ARCH-ENG-016 — the version of a runner's stored plan, for optimistic concurrency.
 *
 * 🔑 IT IS THE STORED `updated_at` STRING, AND THAT IS A DELIBERATE CHOICE OVER A VERSION COLUMN.
 * `plans` has five columns and none of them is a version; adding one is DDL, which cannot run from
 * this machine (PostgREST cannot execute it and the CLI is not linked), so it would be a founder
 * hand-over and this check would wait on it. `updated_at` is already written by the one writer on
 * every save, so a compare-and-set on it is available today and needs no migration.
 *
 * ⚠️ WHAT THAT COSTS, stated rather than discovered later. The value is written from the CALLER's
 * clock (`new Date().toISOString()`), not the database's, so it is **not monotonic** across devices
 * with skewed clocks — fine for compare-and-SET, which only ever tests equality with what was read,
 * but it means the version cannot be used to order two writes. And at millisecond precision two
 * saves inside the same tick would compare equal and the second would not be detected.
 * 📐 Measured on 44 live rows: `updated_at` is NULL on 0, all 44 values are DISTINCT, and **44 of
 * 44 carry a fractional second — 0 landed on an exact second.** Fractional-digit histogram:
 * {1 digit: 1, 2: 7, 3: 35, 6: 1}.
 * 🔴 **THIS PARAGRAPH FIRST SAID "36 of 44, the other 8 landed on an exact second", AND BOTH HALVES
 * WERE WRONG.** I tested `/\.\d{3,}/` — three or more PRINTED digits — and read the other eight as
 * having no sub-second part at all, when they are trailing-zero trimming (`.45+00:00` is 450 ms, not
 * a whole second). **It understated the available precision by a factor of a thousand, in the one
 * paragraph whose job is to bound the collision risk.** A regex over a printed representation is not
 * a measurement of precision.
 * ⚠️ The failure mode of a collision is still a MISSED conflict, which is exactly today's
 * behaviour — so it is never worse, and that conclusion did not depend on the wrong number.
 *
 * 🔻 It is opaque on purpose: a caller passes back what it read and never parses or compares it.
 */
export type PlanVersion = string

/**
 * PLANS-SINGLE-NOT-MAYBE-01 (2026-10-16) — a READ that failed, as distinct from a runner
 * with no plan. Thrown by `fetchPlanForUser`; caught by the dashboard, which shows the
 * "Couldn't load your plan" state instead of the wizard.
 */
export class PlanReadError extends Error {
  constructor(message: string) { super(message); this.name = 'PlanReadError' }
}

/**
 * PLANS-SINGLE-NOT-MAYBE-01 (2026-10-16) — THE one read of a runner's `plans` row.
 *
 * 🔴 WHY ONE OWNER. Eighteen call sites wrote this query by hand, all with `.single()`,
 * which reports ZERO rows as an error: 89 of 94 Supabase warnings in one day were these
 * 406s for runners with no plan yet. Worse, not one of the eighteen read the error, so a
 * REAL database failure was indistinguishable from "no plan", and on the auto-migrate path
 * below that meant saving a runner's OLD gist/legacy plan over their current one (3 live
 * runners exposed, measured 2026-10-16). `.maybeSingle()` returns null data and no error
 * for zero rows; anything left in `error` is a genuine failure, and the caller decides.
 */
export async function readPlanJson(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ plan: Plan | null; version: PlanVersion | null; error: string | null }> {
  const { data, error } = await supabase
    .from('plans')
    .select('plan_json, updated_at')
    .eq('user_id', userId)
    .maybeSingle()
  if (error) return { plan: null, version: null, error: error.message }
  const row = data as { plan_json?: Plan | null; updated_at?: string | null } | null
  return {
    plan: row?.plan_json ?? null,
    version: row?.updated_at ?? null,
    error: null,
  }
}

/**
 * Was a derived row (a cached weekly note) produced BEFORE the plan reached `version`? Parsed, never compared as
 * strings: Postgres trims trailing fractional zeros, so `…:00.12+00:00` and `…:00.120Z` name one instant and sort
 * differently as text. Unknown on either side is not "older", so a cache is kept when the question cannot be
 * answered (SAVEPLAN-PARTIAL-THROW-01).
 */
export function producedBeforeVersion(producedAt: string | null | undefined, version: PlanVersion | null | undefined): boolean {
  if (!producedAt || !version) return false
  const a = Date.parse(producedAt), b = Date.parse(String(version))
  return Number.isFinite(a) && Number.isFinite(b) && a < b
}
