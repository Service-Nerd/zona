// BASEBUILD-SHAPE-01 — what a base-build ramp looks like, measured, so a change to it is declared with a number.
//
// §116 Am. 13's binding condition 1 (Coaching Board 2026-11-20, BASEBUILD-NO-LONG-RUN-01): `measure:fitness` and
// `cohort:shape` never build a ramp, so neither can see the producer this file measures. The corpus is the board's
// own: `cohortGrid` every 7th row, and the low-volume design cohort `cohortGrid` cannot reach (its floor is 20 km/week),
// with the weekend-blocked day sets the live base-build runners use, plus the `cohortGrid` sample again as §12-capped
// (knee) runners, because neither of the board's corpora varies injury and §116 Am. 16 shapes a capped ramp differently
// (the first build of Am. 13 broke Am. 16 there, found by `review:cohort`). Each row is built exactly as the Adjust
// sheet's `acceptBaseBuild` builds it (`generateGetRunningPlan`).

import { cohortGrid, COHORT_PLAN_START } from './cohortGrid'
import { generateGetRunningPlan, getRunningApplies } from './getRunningPlan'
import { weeksBetweenLocal } from './length'
import { isLongRun } from './sessionRole'
import type { GeneratorInput, Plan, Session } from '@/types/plan'

export type BaseBuildCorpus = 'cohort' | 'design' | 'capped'
export interface BaseBuildCase { corpus: BaseBuildCorpus; input: GeneratorInput; plan: Plan | null }

const DAYSETS = [
  { days_available: 3, days_cannot_train: ['tuesday', 'thursday'] },
  { days_available: 3, days_cannot_train: ['monday', 'wednesday', 'sunday'] },
  { days_available: 4, days_cannot_train: [] as string[] },
  { days_available: 4, days_cannot_train: ['monday', 'wednesday', 'saturday'] },
  { days_available: 5, days_cannot_train: ['tuesday'] },
]

/** The board's two corpora, in a fixed order. */
export function baseBuildCorpus(): { corpus: BaseBuildCorpus; input: GeneratorInput }[] {
  const out: { corpus: BaseBuildCorpus; input: GeneratorInput }[] = []
  const grid = cohortGrid()
  for (let i = 0; i < grid.length; i += 7) out.push({ corpus: 'cohort', input: grid[i] })
  for (let i = 0; i < grid.length; i += 7) out.push({ corpus: 'capped', input: { ...grid[i], injury_history: ['knee'] } as GeneratorInput })
  for (const km of [5, 10, 21.1, 42.2]) for (const cwk of [3, 5, 8, 10, 12, 15, 20, 30]) for (const lrFrac of [0, 0.25, 0.4])
    for (const ds of DAYSETS) for (const cap of [30, 45, undefined]) for (const age of [30, 52])
      for (const lvl of ['beginner', 'intermediate']) out.push({ corpus: 'design', input: {
        athlete_name: 'A', age, race_name: 'T', primary_metric: 'distance', plan_start: COHORT_PLAN_START,
        race_distance_km: km, race_date: '2026-10-25', goal: 'finish', resting_hr: 55, max_hr: 184,
        current_weekly_km: cwk, longest_recent_run_km: Math.round(cwk * lrFrac), user_declared_level: lvl,
        recent_quality_training: 'occasional', hard_session_relationship: 'neutral', injury_history: [],
        ...(cap !== undefined ? { max_weekday_mins: cap } : {}), ...ds,
      } as unknown as GeneratorInput })
  return out
}

/** Builds every row a base build applies to. A row that throws is kept with `plan: null`, so it is counted. */
export function buildBaseBuildCases(): BaseBuildCase[] {
  return baseBuildCorpus().filter(r => getRunningApplies(r.input)).map(r => {
    try {
      return { ...r, plan: generateGetRunningPlan(r.input, COHORT_PLAN_START, weeksBetweenLocal(COHORT_PLAN_START, r.input.race_date)).plan }
    } catch { return { ...r, plan: null } }
  })
}

export interface BaseBuildShape {
  plans: number
  failed: number
  /** Every multi-run week has one distinct run length: no long run, no easy run. */
  equalRunPlansPct: number
  /** Multi-run weeks carrying a long run, of all multi-run weeks. */
  longRunWeeksPct: number
  longestSessionMedianKm: number
  longestSessionP90Km: number
  longestSessionMaxKm: number
  /** Plans whose longest session is over twice the runner's longest recent run (where one was declared). */
  overTwiceLongestPct: number
  endKmMedian: number
}

const runsOf = (w: Plan['weeks'][number]) =>
  (Object.values(w.sessions ?? {}) as (Session | undefined)[]).filter((s): s is Session => !!s && s.type !== 'rest' && s.type !== 'cross-train')
const q = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0 }
const r1 = (n: number) => Math.round(n * 10) / 10

export function summariseBaseBuilds(cases: BaseBuildCase[]): BaseBuildShape {
  const built = cases.filter(c => c.plan) as (BaseBuildCase & { plan: Plan })[]
  let equal = 0, multi = 0, withLong = 0, overTwice = 0
  const longest: number[] = [], end: number[] = []
  for (const { input, plan } of built) {
    const ws = plan.weeks.filter(w => runsOf(w).length >= 2)
    multi += ws.length
    withLong += ws.filter(w => runsOf(w).some(s => isLongRun(s))).length
    if (ws.length && ws.every(w => new Set(runsOf(w).map(s => s.distance_km)).size === 1)) equal++
    const l = Math.max(0, ...plan.weeks.flatMap(w => runsOf(w).map(s => Number(s.distance_km ?? 0))))
    longest.push(l)
    const lrr = input.longest_recent_run_km ?? 0
    if (lrr > 0 && l > 2 * lrr) overTwice++
    end.push(plan.weeks[plan.weeks.length - 1]?.weekly_km ?? 0)
  }
  const n = built.length || 1
  return {
    plans: built.length,
    failed: cases.length - built.length,
    equalRunPlansPct: r1(100 * equal / n),
    longRunWeeksPct: r1(100 * withLong / (multi || 1)),
    longestSessionMedianKm: r1(q(longest, 0.5)),
    longestSessionP90Km: r1(q(longest, 0.9)),
    longestSessionMaxKm: r1(Math.max(0, ...longest)),
    overTwiceLongestPct: r1(100 * overTwice / n),
    endKmMedian: r1(q(end, 0.5)),
  }
}

/** Both corpora, summarised separately: an aggregate can hold flat while the design cohort moves. */
export function baseBuildShape(cases = buildBaseBuildCases()): Record<BaseBuildCorpus, BaseBuildShape> {
  return {
    cohort: summariseBaseBuilds(cases.filter(c => c.corpus === 'cohort')),
    design: summariseBaseBuilds(cases.filter(c => c.corpus === 'design')),
    capped: summariseBaseBuilds(cases.filter(c => c.corpus === 'capped')),
  }
}
