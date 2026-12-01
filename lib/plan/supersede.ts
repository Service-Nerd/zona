// PLAN-WEEK-COLLISION-01 — the two predicates that decide when a plan's week-keyed rows
// belong to a plan that no longer exists.
//
// ⚠️ THE STAMP LEFT THIS FILE; THE PREDICATES THAT DECIDE WHETHER TO FIRE IT STAYED
// (`ADR027-B7-PURITY-PAID`, 2026-12-01). `supersedeWeekKeyedRows`, `WEEK_KEYED_TABLES` and the
// two types it returns are now `lib/supabase/supersedeWeekKeyedRows.ts`, because the engine is
// about to be a package (ADR-027 B7 step 3) and a package that writes rows has no inputs.
//
// 🔑 THE SPLIT LINE IS NOT ARBITRARY AND IT IS WHY THIS IS A SPLIT RATHER THAN A MOVE.
// `lib/plan/modifyPlan.ts` imports `isRaceIdentityChange` — an ENGINE module, so moving the
// predicate would have made the engine import persistence transitively, which is the boundary
// this brick exists to restore rather than relocate. **"Is this a new race?" is plan logic;
// "stamp these seven tables" is a database write.** The header that used to sit here explains the
// stamp and moved with it.

/**
 * Does a plan change constitute a NEW RACE, as opposed to a mutation of the
 * current one?
 *
 * Extracted so `savePlanForUser`'s archive decision and the supersede decision
 * are the SAME predicate rather than two copies of one rule — the D-16 class
 * this repo has been bitten by repeatedly (the tier ladder existed in three
 * places; the deload cadence in five). If these two ever disagree, a plan is
 * archived without its rows being stamped, or the reverse.
 */
export function isRaceIdentityChange(
  prior: { race_name?: string | null; race_date?: string | null } | null | undefined,
  next: { race_name?: string | null; race_date?: string | null } | null | undefined,
): boolean {
  if (!prior) return false
  const sig = (m?: { race_name?: string | null; race_date?: string | null } | null) =>
    `${m?.race_name ?? ''}|${m?.race_date ?? ''}`
  return sig(prior) !== sig(next)
}

/**
 * PLAN-REBUILD-SUPERSEDE-01 (2026-10-18) — the weeks whose CALENDAR moved between two plans.
 *
 * THE TWIN `isRaceIdentityChange` LEFT OPEN. Week-keyed rows mean "this week of THIS calendar". A plan rebuilt for
 * the SAME race on a new start date restarts its weeks on other dates, so the race test said "same plan" and the
 * old completions landed on new weeks: the founder's own new plan (Dorney Lake, rebuilt 2026-10-13) showed week 3
 * (2–8 Nov) as done with runs from 7–11 Oct. Measured: 12 such rows across 3 runners.
 *
 * Returns every week number present in BOTH plans whose `date` differs. Foundation weeks (n ≤ 0) and an appended
 * maintenance block (new n) never move an existing week, and an edit that keeps the calendar returns [], so their
 * rows are kept. A week only in one plan has nothing to collide with.
 */
export function calendarChangedWeeks(
  prior: { weeks?: { n: number; date?: string }[] } | null | undefined,
  next: { weeks?: { n: number; date?: string }[] } | null | undefined,
): number[] {
  const before = new Map((prior?.weeks ?? []).map(w => [w.n, w.date]))
  const out: number[] = []
  for (const w of next?.weeks ?? []) {
    const was = before.get(w.n)
    if (before.has(w.n) && was !== w.date) out.push(w.n)
  }
  return out
}
