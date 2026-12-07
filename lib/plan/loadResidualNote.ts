// INJURY-PEAK-JUMP-01 (Coaching Board 2026-10-28, §90 Amendment 3 / §34) — the ramp residual,
// written FROM THE CHECKS' OWN VERDICT.
//
// The note used to be computed mid-build by its own predicate (curve `weekly_km`, any rise over
// the cap). That predicate over-declared on 78% of plans against the 20% the checks warn, could
// name a different week from the one the checker flagged, and could stay silent on a warned plan.
// It is now derived from the violations, so the week and the rise it names are the checker's.
//
// Called at `generateRulePlan`'s single exit and again by `composePlanWithFoundation`, because
// composing foundation weeks re-validates the plan the runner actually receives (ADR-020).

import type { GeneratorInput, Plan } from '@/types/plan'
import type { Violation } from './invariants'

/** The checks whose warning obliges the note. One list, read by the engine and its test. */
export const RAMP_RESIDUAL_CODES: readonly string[] = ['INV-PLAN-DELIVERED-RAMP', 'INV-PLAN-INJURY-CAP-DELIVERED']

export function loadResidualNoteFrom(violations: readonly Violation[], input: Pick<GeneratorInput, 'race_distance_km'>): { note: string; week: number } | null {
  // A rise from a week that prices to 0 km is `Infinity`. It is still the biggest jump, so it is still the one named,
  // in the founder's words rather than as a percentage (`LOAD-NOTE-INFINITY-01`, 2026-12-06).
  const ramp = violations.filter(v => RAMP_RESIDUAL_CODES.includes(v.code) && v.ramp && v.week > 0)
  if (!ramp.length) return null
  // The injury arm is the more specific statement for the runner it applies to; otherwise the largest rise.
  const injury = ramp.filter(v => v.code === 'INV-PLAN-INJURY-CAP-DELIVERED')
  const pool = injury.length ? injury : ramp
  const v = pool.reduce((a, b) => (b.ramp!.rise_pct > a.ramp!.rise_pct ? b : a))
  const { rise_pct, cap_pct, scope } = v.ramp!
  const rise = Math.round(rise_pct)
  const head = !Number.isFinite(rise_pct)
    ? `Week ${v.week} is a big step up from last week. Ease into it.`
    : scope === 'non_long'
    ? `In week ${v.week} your easy and quality running rises about ${rise}%, above the ${cap_pct}% weekly ceiling your injury history sets.`
    : `Week ${v.week} rises about ${rise}%, above the ${cap_pct}% weekly growth we normally allow.`
  // D6 — "your race sets the long run" is §24's floor, which exists only above 10K.
  const reason = input.race_distance_km > 10 ? ' Your race sets the long run, so it cannot be cut to fit.' : ''
  return {
    note: `${head}${reason} Keep the easy days easy that week, and move the long run rather than shorten it if the week is not going well.`,
    week: v.week,
  }
}

/** One warned week and the scope its declaration speaks to (`non_long`: the injury cap, which names the injury history). */
export type LoadResidualWeek = { week: number; scope: 'week' | 'non_long' }

/**
 * PLAN-NOTE-MULTIWEEK-RAMP-01 (Coaching Board 2026-11-20, CORRECT; §90 Am. 3): EVERY warned week, from the same
 * verdict, distinct and in week order. A week both codes warn is `non_long`: that week carries
 * `INV-PLAN-INJURY-CAP-DELIVERED`, so its declaration names the injury history.
 */
export function loadResidualWeeksFrom(violations: readonly Violation[]): LoadResidualWeek[] {
  const by = new Map<number, LoadResidualWeek['scope']>()
  for (const v of violations) {
    if (!RAMP_RESIDUAL_CODES.includes(v.code) || !v.ramp || !(v.week > 0)) continue
    const scope = v.code === 'INV-PLAN-INJURY-CAP-DELIVERED' ? 'non_long' : 'week'
    if (by.get(v.week) !== 'non_long') by.set(v.week, scope)
  }
  return Array.from(by, ([week, scope]) => ({ week, scope })).sort((a, b) => a.week - b.week)
}

/** The plan tile when more than one week is stamped (founder delegation, 2026-11-20): it never names one week, so it
 *  cannot disagree with the calendar, which marks each of them. */
export const LOAD_RESIDUAL_MULTI_NOTE = {
  week: 'A few weeks rise more than we normally allow. Each one is marked on its week.',
  non_long: 'A few weeks rise more than your injury history would normally allow. Each one is marked on its week.',
} as const

type ResidualMeta = { load_residual_note?: string; load_residual_week?: number; load_residual_weeks?: LoadResidualWeek[] }

/**
 * THE ONE ACCESSOR for a week's stamp (Design Board 2026-11-20, MULTIWEEK ruling 4). Every surface reads it; none reads
 * `load_residual_week` to place a mark, and none infers scope from the note string. A stored plan with only
 * `load_residual_week` returns null for every week (live-plan policy: its tile is unchanged, its calendar unmarked).
 */
export function loadResidualWeekScope(meta: ResidualMeta | null | undefined, weekN: number): LoadResidualWeek['scope'] | null {
  return meta?.load_residual_weeks?.find(w => w.week === weekN)?.scope ?? null
}

/** Stamp or clear the note, its named week and the full warned set on `plan.meta`, from `violations` of THAT plan. */
export function reconcileLoadResidualNote(plan: Plan, violations: readonly Violation[], input: Pick<GeneratorInput, 'race_distance_km'>): void {
  const meta = plan.meta as Plan['meta'] & ResidualMeta
  const r = loadResidualNoteFrom(violations, input)
  const weeks = loadResidualWeeksFrom(violations)
  if (r) {
    meta.load_residual_week = r.week
    meta.load_residual_weeks = weeks
    meta.load_residual_note = weeks.length > 1
      // The injury wording only when EVERY stamped week is the injury cap's: a whole-week rise is not one (code review).
      ? LOAD_RESIDUAL_MULTI_NOTE[weeks.every(w => w.scope === 'non_long') ? 'non_long' : 'week']
      : r.note
  } else { delete meta.load_residual_note; delete meta.load_residual_week; delete meta.load_residual_weeks }
}
