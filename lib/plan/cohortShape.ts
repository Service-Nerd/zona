// COHORT-SHAPE-01 — what a change does to the SHAPE of a population of plans.
//
// THE GAP THIS CLOSES. The engine already has two regression harnesses and
// neither can see the failure that matters most:
//
//   `npm run verify`      proves plans are VALID    (0 invariant violations)
//   `npm run verify:parity` proves plans are UNCHANGED (byte-identical hashes)
//
// A plan can be perfectly valid, and a change can be a legitimate intended
// change (so parity is expected to differ), while silently reclassifying a
// whole cohort. That happened on 2026-09-11: extending §81's obligation to
// structured sessions took `volume_profile: 'maintenance'` from 20% to 80% of
// plans at a 30-minute weekday cap — a +60pp swing, the same magnitude the
// Coaching Board REJECTED on 2026-09-06 — and the suite stayed green through
// all of it. 16,038 plans, zero violations, nothing to see.
//
// So this measures the third question: **did the population change shape?**
// Rates and distributions, not validity and not identity. A move in any of them
// is not automatically wrong — it is automatically something that must be
// DECLARED, with a number, before it ships.

import type { Plan, GeneratorInput, Week } from '@/types/plan'
import { sessionKmSelfPaced, roundingAllowanceKm } from './sessionDistance'
import { isLongRun } from './sessionRole'
import { isDeloadWeekObject } from './deloadCadence'
import { GENERATION_CONFIG } from './generationConfig'
import { checkParam } from '@/lib/engine/catalogue/checkParams'
import { hasDeliveredCapInjury, hasVolumeCappedInjuryHistory } from './injuryScope'

export interface CohortShape {
  /** Inputs attempted, and how they resolved. A drop in `generated` is itself a
   *  finding — a grid that stops generating reports perfect rates for nothing. */
  attempted: number
  generated: number
  refused: number
  failed: number

  /** Classification rates, as a percentage of GENERATED plans. These are the
   *  numbers the Coaching Board weighs when it accepts or rejects a change. */
  maintenancePct: number
  constrainedByInputsPct: number
  volumeConstrainedPct: number
  timeCompressedPct: number
  /** A plan carrying any runner-facing constraint note. */
  constraintNotePct: number

  /** Prescription shape. */
  meanQualityPerBuildWeek: number
  plansWithNoQualityPct: number
  meanDeliveredPeakKm: number
  meanPlanWeeks: number
  earlyQualityOnsetPct: number
  /** §44's runner-facing demand label.
   *
   *  ⚠️ ADDED 2026-09-19 BECAUSE A 16pp SWING IN IT WENT UNSEEN. The §44
   *  Amendment (DIFFICULTY-SHORTFALL-01) moved 751 plans off `comfortable`
   *  — 64% -> 48% of the corpus — and `cohort:shape` reported no change,
   *  because the band was not one of the rates it tracked. That is precisely
   *  the failure this harness exists to prevent, one field short of catching
   *  it. The band is the first thing a runner reads about their plan; a
   *  population-level move in it is a change of product, not of wording. */
  difficultyComfortablePct: number

  /** Per-distance maintenance rate — an aggregate can hold steady while one
   *  distance swings hard, which is how a marathon-only regression hides. */
  maintenanceByDistance: Record<string, number>
}

const pct = (n: number, d: number) => d > 0 ? +(n / d * 100).toFixed(1) : 0
const mean = (a: number[]) => a.length ? +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(2) : 0

/**
 * A week's volume, as the ENGINE computed it.
 *
 * ⚠️ This used to re-sum `distance_km` across the sessions, and that was wrong
 * in a way that mattered: a beginner's plan is DURATION-ANCHORED — sessions
 * carry `duration_mins` with `distance_km` null, because without pace data the
 * engine prescribes time rather than distance. Re-summing distance reported
 * those weeks as **0 km**, so the one harness built to prove a cohort had not
 * been reshaped was blind to the cohort this product is about to onboard.
 *
 * `Week.weekly_km` is the engine's own stamped answer (`sumWeeklyKm`, which
 * divides duration by easy pace where distance is absent). Using it means one
 * definition, and it is the number the runner sees.
 */
const deliveredKm = (w: Week) => w.weekly_km ?? 0

export interface CohortCase { input: GeneratorInput; plan: Plan | null; refused: boolean }

/** Reduce a set of generated plans to a comparable shape. Pure. */
export function summariseCohort(cases: CohortCase[]): CohortShape {
  const plans = cases.filter(c => c.plan).map(c => ({ plan: c.plan!, input: c.input }))
  const g = plans.length

  let maint = 0, constrained = 0, volConstrained = 0, timeCompressed = 0, note = 0
  let noQuality = 0
  let comfortableBand = 0, earlyOnset = 0
  const qualityPerWeek: number[] = []
  const peaks: number[] = []
  const weeks: number[] = []
  const byDistTotal: Record<string, number> = {}
  const byDistMaint: Record<string, number> = {}

  for (const { plan, input } of plans) {
    const meta = plan.meta as unknown as Record<string, unknown>
    const isMaint = meta.volume_profile === 'maintenance'
    if (isMaint) maint++
    if (meta.compression_classification === 'constrained_by_inputs') constrained++
    if (meta.volume_constrained) volConstrained++
    if (meta.time_compressed) timeCompressed++
    if (meta.volume_constraint_note) note++
    if (meta.early_quality_onset) earlyOnset++

    const key = String(input.race_distance_km)
    byDistTotal[key] = (byDistTotal[key] ?? 0) + 1
    if (isMaint) byDistMaint[key] = (byDistMaint[key] ?? 0) + 1

    const real = plan.weeks.filter(w => w.n >= 1)
    weeks.push(real.length)

    const buildWeeks = real.filter(w => w.phase === 'build')
    const qCount = buildWeeks.map(w =>
      Object.values(w.sessions).filter(s => s?.type === 'quality').length)
    if (qCount.length) qualityPerWeek.push(mean(qCount))

    if (real.every(w => Object.values(w.sessions).every(s => s?.type !== 'quality'))) noQuality++
    if (plan.meta?.difficulty_band === 'comfortable') comfortableBand++

    const nonTaper = real.filter(w => w.phase !== 'taper')
    if (nonTaper.length) peaks.push(Math.max(...nonTaper.map(deliveredKm)))
  }

  const maintenanceByDistance: Record<string, number> = {}
  for (const k of Object.keys(byDistTotal).sort()) {
    maintenanceByDistance[k] = pct(byDistMaint[k] ?? 0, byDistTotal[k])
  }

  return {
    attempted: cases.length,
    generated: g,
    refused: cases.filter(c => c.refused).length,
    failed: cases.filter(c => !c.plan && !c.refused).length,
    maintenancePct: pct(maint, g),
    constrainedByInputsPct: pct(constrained, g),
    volumeConstrainedPct: pct(volConstrained, g),
    timeCompressedPct: pct(timeCompressed, g),
    constraintNotePct: pct(note, g),
    meanQualityPerBuildWeek: mean(qualityPerWeek),
    plansWithNoQualityPct: pct(noQuality, g),
    meanDeliveredPeakKm: mean(peaks),
    meanPlanWeeks: mean(weeks),
    earlyQualityOnsetPct: pct(earlyOnset, g),
    difficultyComfortablePct: pct(comfortableBand, g),
    maintenanceByDistance,
  }
}

/** Long-run share of the peak week — kept out of the summary deliberately: it is
 *  derived from `isLongRun`, and a change to THAT classifier would move the
 *  metric without the engine changing. Exported for ad-hoc use only. */
export function longRunShareOfPeak(plan: Plan): number {
  const real = plan.weeks.filter(w => w.n >= 1 && w.phase !== 'taper')
  if (!real.length) return 0
  const peak = real.reduce((a, b) => deliveredKm(a) > deliveredKm(b) ? a : b)
  const total = deliveredKm(peak)
  // SESSION-KM-02 — was `?? 0`, which read every beginner's long run as zero.
  // This metric is deliberately outside the baselined summary, so the error did
  // not corrupt any published measurement — but it is the same trap that made
  // this harness understate delivered peak by 30% on its first cut.
  const lr = sessionKmSelfPaced(Object.values(peak.sessions).find(s => s && isLongRun(s))) ?? 0
  return total > 0 ? +(lr / total * 100).toFixed(1) : 0
}

// COHORT-GRID-TRAINING-AGE-01 (2026-12-07) — the shallow-age grid, reduced to what a load ruling needs.
//
// Per training age: the cohort shape (`summariseCohort`, the same reduction `cohort:shape` gates) and a ramp
// tally on the DELIVERED weeks, by `INV-PLAN-DELIVERED-RAMP`'s own definitions read from config and the
// catalogue rather than retyped: a week counts when it rises past §2's cap and the absolute floor, and is
// "warned" when it also clears the check's tolerance. "Silent" is the band between, which the check does not
// report (RAMP-SILENT-BAND-01). Like the check, there is no `before > 0` guard: a rise from a zero-priced week
// reads Infinity% and is warned once it clears the floor. Long-run steps over `LONG_RUN_PROGRESSION_CAP_PCT` are
// split by whether `LONG_RUN_PROGRESSION_CAP_ABS_KM` allowed them. Distances are `sessionKmSelfPaced`, so a
// duration-anchored (beginner) long run is priced, never read as 0. Pure.
export interface RampTally {
  plans: number
  /** Weeks over §2's cap but inside the check's tolerance: not reported to the runner. */
  silentWeeks: number
  /** Weeks the delivered-ramp check warns. */
  warnedWeeks: number
  /** Plans with two or more consecutive weeks over §2's cap. */
  plansBackToBack: number
  /** Long-run steps above the percentage cap that the absolute allowance permits. */
  longRunStepsAbsAllowed: number
  /** Long-run steps above BOTH caps. */
  longRunStepsOverBoth: number
}

const weekKm = (w: Week) => Object.values(w.sessions ?? {}).reduce((a, s) => a + (s ? (sessionKmSelfPaced(s) ?? 0) : 0), 0)
const longRunKm = (w: Week) => Math.max(0, ...Object.values(w.sessions ?? {}).filter(s => !!s && isLongRun(s)).map(s => sessionKmSelfPaced(s) ?? 0))

export function rampTally(cases: CohortCase[]): RampTally {
  const cap = GENERATION_CONFIG.MAX_WEEKLY_VOLUME_INCREASE_PCT
  const floorKm = GENERATION_CONFIG.DELIVERED_ABSOLUTE_FLOOR_KM
  const lrPct = GENERATION_CONFIG.LONG_RUN_PROGRESSION_CAP_PCT
  const lrAbs = GENERATION_CONFIG.LONG_RUN_PROGRESSION_CAP_ABS_KM
  const t: RampTally = { plans: 0, silentWeeks: 0, warnedWeeks: 0, plansBackToBack: 0, longRunStepsAbsAllowed: 0, longRunStepsOverBoth: 0 }
  for (const { input, plan } of cases) {
    if (!plan) continue
    t.plans++
    const W = plan.weeks.filter(w => w.n >= 1)
    let run = 0, backToBack = false
    for (let j = 1; j < W.length; j++) {
      const w = W[j]!, prev = W[j - 1]!
      if (isDeloadWeekObject(w) || isDeloadWeekObject(prev) || w.phase === 'taper' || w.type === 'race') { run = 0; continue }
      // As the check (§94 Am. 7): after a §47 step-back, a healthy runner's week is measured against the week before it.
      const pre = !hasDeliveredCapInjury(input.injury_history) && prev.peak_stepback === true && j >= 2 ? W[j - 2]! : null
      const base = pre && weekKm(pre) > weekKm(prev) ? pre : prev
      const now = weekKm(w), before = weekKm(base)
      const over = now > (input.current_weekly_km ?? 0)
        && (now - before) / before * 100 > cap && now - before > floorKm
      if (over) {
        const runs = (x: Week) => Object.values(x.sessions ?? {}).filter(s => !!s && (sessionKmSelfPaced(s) ?? 0) > 0).length
        // As the check (§94 Am. 6): knee/shin runners (ADR-022's levers) keep §90's allowance; everyone else gets the derived rounding allowance.
        const allowance = hasVolumeCappedInjuryHistory(input.injury_history) ? before * checkParam('INV-PLAN-INJURY-CAP-DELIVERED', 'delivered_rounding_tolerance_pct') / 100
          : roundingAllowanceKm(runs(w), runs(base))
        if (now - before > before * cap / 100 + allowance) t.warnedWeeks++; else t.silentWeeks++
        if (++run >= 2) backToBack = true
      } else run = 0
      const a = longRunKm(prev), b = longRunKm(w)
      if (a > 0 && (b - a) / a * 100 > lrPct) {
        if (b - a <= lrAbs) t.longRunStepsAbsAllowed++; else t.longRunStepsOverBoth++
      }
    }
    if (backToBack) t.plansBackToBack++
  }
  return t
}

export type ShallowAgeShape = Record<string, { shape: CohortShape; ramp: RampTally }>

export function summariseShallowAge(cases: CohortCase[]): ShallowAgeShape {
  const by: Record<string, CohortCase[]> = {}
  for (const c of cases) (by[String(c.input.training_age)] ??= []).push(c)
  return Object.fromEntries(Object.entries(by).map(([age, cs]) => [age, { shape: summariseCohort(cs), ramp: rampTally(cs) }]))
}
