/**
 * PLAN-ZONE-VS-HRTARGET-01 — when a runner's HR changes, the plan comes with it.
 *
 * 🔴 THE DEFECT, ON A REAL PLAN. `e49ea589` was generated with max_hr 198 and
 * the runner later corrected it to 203. `DashboardClient` updated `plan.meta`
 * and left every session's `hr_target` on the old band, so the session-detail
 * HEADER (which derives bpm from `session.zone` + meta) read
 * **"Zone 3 · 161–175 bpm"** above a coach note reading **"158–171 bpm"**.
 * Measured on **6 of 22 live plans**, every quality session of each.
 *
 * ⚠️ Three copies of one truth — `user_settings`, `plan.meta`,
 * `session.hr_target` — and the two writers updated different pairs. Nothing
 * wrote the third.
 */
import { describe, it, expect } from 'vitest'
import { generateRulePlan } from './ruleEngine'

import { applyHrToPlan, computeZones } from './zones'
import { isShakeout } from './sessionRole'
import { hrBandFor } from './hrBand'
import { bandForAnchors, anchorsForQualityPrescription } from './anchorBand'
import { catalogueRowFor } from './catalogueLink'
import type { GeneratorInput } from '@/types/plan'
import { gateViolations } from '@/lib/engine/gate'

const PLAN_START = '2026-04-27'

/** The live shape: the runner from e49ea589, at his ORIGINAL HR values. */
const AT_GENERATION = {
  athlete_name: 'Athlete', age: 26, race_name: 'Test', primary_metric: 'distance',
  plan_start: PLAN_START, race_distance_km: 5, race_date: '2026-06-27',
  goal: 'time_target', target_time: '0:25:00',
  resting_hr: 63, max_hr: 198, current_weekly_km: 30, longest_recent_run_km: 12,
  fitness_level: 'beginner', recent_quality_training: 'occasional',
  hard_session_relationship: 'neutral', injury_history: ['plantar fasciitis'],
  days_available: 3, days_cannot_train: ['mon', 'tue', 'thu', 'fri'],
} as unknown as GeneratorInput

const CORRECTED = { rhr: 63, mhr: 203 }
const dz = <T extends { code: string }>(v: T[]) => v.filter(x => x.code === 'INV-PLAN-DISPLAY-ZONE-MATCHES-WORK')

describe('PLAN-ZONE-VS-HRTARGET-01 — an HR correction reaches the sessions', () => {
  it('REPRODUCES THE BUG: a meta-only update leaves the sessions on the old band', () => {
    const plan = generateRulePlan(AT_GENERATION, 'paid', PLAN_START)
    expect(dz(gateViolations(plan, AT_GENERATION, 'saved'))).toEqual([])   // correct at generation

    // Exactly what DashboardClient.tsx:2654 did — meta, and nothing else.
    const metaOnly = {
      ...plan,
      meta: { ...plan.meta, resting_hr: CORRECTED.rhr, max_hr: CORRECTED.mhr,
              zone2_ceiling: Math.round(CORRECTED.rhr + 0.70 * (CORRECTED.mhr - CORRECTED.rhr)) },
    }
    const after = dz(gateViolations(metaOnly as never, { ...AT_GENERATION, ...{ resting_hr: CORRECTED.rhr, max_hr: CORRECTED.mhr } } as never, 'saved'))
    expect(after.length).toBeGreaterThan(0)
    // ADR-026 amended the diagnostic's wording with the rule (the label must name exactly the
    // zones the target overlaps), so this asserts the SUBSTANCE: the finding is the label read
    // against the HR target, and it names the zone the target actually falls in (ADR-027 B8:
    // the gate's verifier states it in `message`; the old checker's `actual` is gone).
    expect(after[0].message).toMatch(/label against the HR target \(Zone /)
  })

  it('applyHrToPlan closes it — zone and hr_target agree again', () => {
    const plan = generateRulePlan(AT_GENERATION, 'paid', PLAN_START)
    const fixed = applyHrToPlan(plan as never, CORRECTED.rhr, CORRECTED.mhr)
    const input = { ...AT_GENERATION, resting_hr: CORRECTED.rhr, max_hr: CORRECTED.mhr } as never
    expect(dz(gateViolations(fixed as never, input, 'saved'))).toEqual([])
  })

  // §84 Am. 4 (FOUNDER-PLAN-REVIEW-01 Q5): a beginner keeps the zone table, so the derived path is reached through
  // the same runner one level up; the beginner itself is pinned to the zone table below.
  it.each([['intermediate', true], ['beginner', false]] as const)('writes the NEW band, not merely a consistent one (%s)', (level, estimated) => {
    // A fix that set both fields to the OLD value would also pass the invariant.
    // This pins the actual numbers the runner should now be training at.
    const z = computeZones(CORRECTED.mhr, CORRECTED.rhr)
    const plan = generateRulePlan({ ...AT_GENERATION, fitness_level: level } as GeneratorInput, 'paid', PLAN_START)
    const fixed = applyHrToPlan(plan as never, CORRECTED.rhr, CORRECTED.mhr) as never as typeof plan
    // 🔴 THIS ASSERTION USED TO READ `for (const s of quality) expect(...).toBe(z.qualityHR)`
    // AND IT IS HOW PLAN-VO2MAX-BAND-01 SHIPPED. A VO2max session is typed
    // `quality` and takes the INTERVALS band, so that line asserted the bug as
    // the requirement — and passed, only because this fixture is a 5K beginner
    // plan that happens to contain no VO2max session. It now asks the band owner
    // which band each session is in, exactly as the code under test does.
    const quality = fixed.weeks.flatMap(w => Object.values(w.sessions)).filter(s => s?.type === 'quality')
    expect(quality.length).toBeGreaterThan(0)
    // §84 Am. 3: this fixture has no benchmark, so its bands are derived from the VDOT its level table implies
    // (stamped as `vdot_band_estimate`), at the CORRECTED heart rates; goal-paced work keeps the zone table.
    expect(typeof fixed.meta.vdot_band_estimate, 'estimate stamped only off the beginner table').toBe(estimated ? 'number' : 'undefined')
    const runner = { maxHr: CORRECTED.mhr, restingHr: CORRECTED.rhr, vdot: fixed.meta.vdot_band_estimate }
    let derivedSeen = 0
    for (const s of quality) {
      const band = hrBandFor(s as never)
      const goalPaced = (s as { stimulus?: string }).stimulus === 'race_pace'
      const derived = goalPaced || band === null ? null
        : bandForAnchors(band === 'intervals' ? ['I'] : anchorsForQualityPrescription(catalogueRowFor(s as never)), runner)
      if (derived) { derivedSeen++; expect(s!.hr_target).toBe(derived.hr) }
      else if (band === 'intervals') expect(s!.hr_target).toBe(z.intervalsHR)
      else if (band === 'quality') expect(s!.hr_target).toBe(z.qualityHR)
      // band === null: unresolvable row, deliberately untouched by applyHrToPlan
    }
    if (estimated) expect(derivedSeen, 'no session took a derived band, so the estimate path is unreached').toBeGreaterThan(0)
    else expect(derivedSeen, 'a beginner took a derived band').toBe(0)
    expect(fixed.meta.zone2_ceiling).toBe(z.zone2Ceiling)
  })

  it('a SHAKEOUT keeps its Z1 ceiling — decided by role, never by label (D-17)', () => {
    const z = computeZones(CORRECTED.mhr, CORRECTED.rhr)
    const plan = generateRulePlan(AT_GENERATION, 'paid', PLAN_START)
    const fixed = applyHrToPlan(plan as never, CORRECTED.rhr, CORRECTED.mhr) as never as typeof plan
    const shakeouts = fixed.weeks.flatMap(w => Object.values(w.sessions)).filter(s => s && isShakeout(s))
    expect(shakeouts.length, 'fixture must contain a race-week shakeout').toBeGreaterThan(0)
    for (const s of shakeouts) expect(s!.hr_target).toBe(z.shakeoutHR)
    expect(z.shakeoutHR).not.toBe(z.easyHR)   // the two ceilings genuinely differ
  })

  it('touches ONLY the HR fields — distance, duration, day and week survive', () => {
    // week_n/day are cross-table keys (PLAN-WEEK-COLLISION-01). If this pass moved
    // them, completions and run links would silently point at the wrong sessions.
    const plan = generateRulePlan(AT_GENERATION, 'paid', PLAN_START)
    const before = JSON.parse(JSON.stringify(plan))
    const fixed = applyHrToPlan(plan as never, CORRECTED.rhr, CORRECTED.mhr) as never as typeof plan
    expect(fixed.weeks.length).toBe(before.weeks.length)
    fixed.weeks.forEach((w, i) => {
      expect(w.n).toBe(before.weeks[i].n)
      for (const [day, s] of Object.entries(w.sessions)) {
        const b = before.weeks[i].sessions[day]
        if (!s || !b) { expect(!!s).toBe(!!b); continue }
        expect(s.distance_km).toBe(b.distance_km)
        expect(s.duration_mins).toBe(b.duration_mins)
        expect(s.label).toBe(b.label)
        expect(s.coach_notes).toEqual(b.coach_notes)
      }
    })
  })

  it('is a no-op on junk input rather than corrupting a plan', () => {
    const plan = generateRulePlan(AT_GENERATION, 'paid', PLAN_START)
    for (const [rhr, mhr] of [[NaN, 203], [63, NaN], [63, 0], [63, -5]] as const) {
      expect(applyHrToPlan(plan as never, rhr, mhr)).toBe(plan)
    }
  })
})
