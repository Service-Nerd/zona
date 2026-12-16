/**
 * THRESHOLD-BAND-UNBENCHMARKED-01 (§84 Amendment 3) and ANCHOR-BAND-ORDERING-PAIR-01 (§83 Amendment), one release.
 *
 * A runner with no benchmark had no VDOT, so every threshold session kept the zone-table band, whose floor IS the easy
 * ceiling (ADR-026 §1). The level pace table is a VDOT in disguise (its E and T agree within 2.5), so the HR band is
 * derived from the VDOT the runner's own T pace implies. No pace moves. Measured on 26,028 unbenchmarked grid plans:
 * threshold sessions on `Zone 3` 87,468 → 3,312 (the rest goal-paced, out of ADR-026's scope).
 */
import { describe, it, expect } from 'vitest'
import { generateRulePlan } from './ruleEngine'
import { applyHrToPlan } from './zones'
import { buildFallbackPace } from './runnerPace'
import { catalogueRowFor } from './catalogueLink'
import { gateViolations } from '@/lib/engine/gate'
import type { GeneratorInput, Plan, Session } from '@/types/plan'

const START = '2026-04-27'
const THRESHOLD_ROWS = new Set(['tempo_continuous', 'threshold_mile_repeats', 'threshold_pyramid'])

/** The founder's stored generator input (2026-12-16), names stripped: product values, not a hand-built shape. */
const MARATHON: GeneratorInput = {
  age: 44, goal: 'time_target', max_hr: 185, terrain: 'road', race_date: '2027-04-24', race_name: 'Test', resting_hr: 48,
  target_time: '4:00:00', athlete_name: 'Athlete', training_age: '2-5yr', max_hr_source: 'user_confirmed', days_available: 4,
  race_distance_km: 42.2, current_weekly_km: 35, days_cannot_train: ['monday', 'wednesday', 'saturday'],
  user_declared_level: 'experienced', longest_recent_run_km: 17, preferred_long_run_day: 'sun',
  recent_quality_training: 'regular', hard_session_relationship: 'love',
} as unknown as GeneratorInput
const MARATHON_START = '2026-12-21', MARATHON_TODAY = '2026-12-16'

/** A grid row whose plan carries a goal-paced 10K session in the interval band (found by the composition sweep). */
const TENK_GOAL: GeneratorInput = {
  athlete_name: 'Athlete', age: 35, race_name: 'Test', primary_metric: 'distance', plan_start: START,
  race_distance_km: 10, race_date: '2026-10-25', goal: 'time_target', target_time: '0:49:30', resting_hr: 55, max_hr: 184,
  current_weekly_km: 40, longest_recent_run_km: 16, recent_quality_training: 'occasional',
  hard_session_relationship: 'neutral', training_age: '2-5yr', days_available: 5, days_cannot_train: [],
  injury_history: [], user_declared_level: 'intermediate', benchmark: { type: 'race', distance_km: 10, time: '0:50:00' },
  acknowledged_days_warning: true, acknowledged_prep_warning: true,
} as unknown as GeneratorInput

const gen = (i: GeneratorInput): Plan => i.race_distance_km === 42.2
  ? generateRulePlan(i, 'paid', MARATHON_START, undefined, MARATHON_TODAY)
  : generateRulePlan(i, 'paid', START, undefined, START)
const sessions = (p: Plan): Session[] => p.weeks.flatMap(w => Object.values(w.sessions ?? {}).filter((s): s is Session => !!s))

describe('§84 Am. 3 — the level table implies a VDOT, and the HR band is derived from it', () => {
  it('the estimate per level is the VDOT whose T band centres on the table T pace', () => {
    // §84 Am. 4 (FOUNDER-PLAN-REVIEW-01 Q5): not for a beginner, whose bands stay on the zone table pending §24b.
    expect(buildFallbackPace('beginner').vdotEstimate).toBeUndefined()
    expect(buildFallbackPace('intermediate').vdotEstimate).toBe(35.4)
    expect(buildFallbackPace('experienced').vdotEstimate).toBe(42.1)
    // Never a measurement: the guide still says it was not priced from a VDOT.
    expect(buildFallbackPace('intermediate').vdot).toBeNull()
  })

  it('an unbenchmarked plan with an HR reserve prescribes threshold above the easy ceiling, pace unchanged', () => {
    const p = gen(MARATHON)
    expect(p.meta.vdot).toBeUndefined()
    expect(typeof p.meta.vdot_band_estimate).toBe('number')
    const t = sessions(p).filter(s => THRESHOLD_ROWS.has(s.catalogue_id ?? '') && s.stimulus !== 'race_pace')
    expect(t.length, 'fixture reaches no threshold session').toBeGreaterThan(0)
    for (const s of t) {
      expect(s.zone).toBe('Zone 4')
      const lo = Number(/^(\d+)/.exec(s.hr_target ?? '')?.[1])
      expect(lo).toBeGreaterThan(p.meta.zone2_ceiling as number)
    }
    // The pace is still the level table's: the estimate is read for HR only.
    expect(t.some(s => s.pace_target === buildFallbackPace('intermediate').qualityPaceStr
      || s.pace_target === buildFallbackPace('experienced').qualityPaceStr)).toBe(true)
    expect(gateViolations(p, MARATHON, 'saved').filter(v => v.severity === 'error')).toEqual([])
  })

  it('no resting HR: no reserve, so the zone table stays (declared residual)', () => {
    const p = gen({ ...MARATHON, resting_hr: undefined } as GeneratorInput)
    const t = sessions(p).filter(s => THRESHOLD_ROWS.has(s.catalogue_id ?? ''))
    expect(t.length).toBeGreaterThan(0)
    for (const s of t) expect(s.zone).not.toBe('Zone 4')
  })

  it('a benchmarked plan carries no estimate: a measured VDOT wins', () => {
    expect(gen(TENK_GOAL).meta.vdot_band_estimate).toBeUndefined()
  })
})

describe('the HR recalculation reproduces what generation wrote', () => {
  const unchangedBy = (p: Plan) => {
    const r = applyHrToPlan(p as never, p.meta.resting_hr as number, p.meta.max_hr as number) as unknown as Plan
    const moved: string[] = []
    p.weeks.forEach((w, i) => Object.entries(w.sessions ?? {}).forEach(([d, s]) => {
      const b = r.weeks[i].sessions[d as keyof typeof w.sessions]
      if (s && b && (s.zone !== b.zone || s.hr_target !== b.hr_target)) moved.push(`w${w.n} ${d} ${s.catalogue_id} ${s.zone} -> ${b.zone}`)
    }))
    return moved
  }

  it('unbenchmarked: the estimate is stamped and read, and goal-paced Zone 3 work stays on the zone table', () => {
    const p = gen(MARATHON)
    expect(sessions(p).some(s => s.stimulus === 'race_pace' && s.zone === 'Zone 3'), 'no goal-paced Zone 3 session').toBe(true)
    expect(unchangedBy(p)).toEqual([])
  })

  it('benchmarked: a goal-paced session in the interval band is not re-derived as an I band (found 2026-12-16)', () => {
    const p = gen(TENK_GOAL)
    expect(sessions(p).some(s => s.stimulus === 'race_pace' && s.zone === 'Zone 4–5'), 'no goal-paced interval-band session').toBe(true)
    expect(unchangedBy(p)).toEqual([])
  })

  it('forward-only: an unbenchmarked plan built before this release (no estimate) keeps its zone-table band', () => {
    const p = gen(MARATHON)
    const old = JSON.parse(JSON.stringify(p)) as Plan
    delete (old.meta as { vdot_band_estimate?: number }).vdot_band_estimate
    for (const s of sessions(old)) if (THRESHOLD_ROWS.has(s.catalogue_id ?? '')) { s.zone = 'Zone 3'; s.hr_target = 'x' }
    const r = applyHrToPlan(old as never, p.meta.resting_hr as number, p.meta.max_hr as number) as unknown as Plan
    for (const s of sessions(r)) if (THRESHOLD_ROWS.has(s.catalogue_id ?? '') && s.stimulus !== 'race_pace') expect(s.zone).toBe('Zone 3')
  })
})

describe('INV-PLAN-HR-MATCHES-PACE is forward-only, as its producer is', () => {
  const hrPace = (p: Plan) => gateViolations(p, MARATHON, 'saved').filter(v => v.code === 'INV-PLAN-HR-MATCHES-PACE')
  const skewed = () => {
    const p = JSON.parse(JSON.stringify(gen(MARATHON))) as Plan
    for (const s of sessions(p)) if (THRESHOLD_ROWS.has(s.catalogue_id ?? '') && s.stimulus !== 'race_pace') s.hr_target = '120–130 bpm'
    return p
  }
  it('an anchor-stamped plan whose band disagrees with its pace fires', () => expect(hrPace(skewed()).length).toBeGreaterThan(0))
  it('a plan built before ADR-026 (no stamp) keeps its zone-table band and is not judged against an anchor', () => {
    const p = skewed(); delete (p.meta as { hr_band_source?: string }).hr_band_source
    expect(hrPace(p)).toEqual([])
  })
})

describe('§83 Am. — INV-PLAN-INTENSITY-ORDERING classifies by the stamped row, never the zone string', () => {
  const ordering = (p: Plan, i: GeneratorInput) => gateViolations(p, i, 'saved').filter(v => v.code === 'INV-PLAN-INTENSITY-ORDERING')

  it('a T-pace session labelled Zone 4 stays on the threshold side (the 792-plan false positive)', () => {
    const p = gen(MARATHON)
    expect(sessions(p).some(s => THRESHOLD_ROWS.has(s.catalogue_id ?? '') && s.zone === 'Zone 4')).toBe(true)
    expect(ordering(p, MARATHON)).toEqual([])
  })

  it('a threshold session relabelled Zone 5 and priced faster than VO2max work still fires (the label cannot hide it)', () => {
    const p = gen(TENK_GOAL)
    const broken = JSON.parse(JSON.stringify(p)) as Plan
    const thr = sessions(broken).filter(s => s.type === 'quality' && s.stimulus !== 'race_pace' && catalogueRowFor(s)?.category === 'threshold' && s.pace_target)
    expect(thr.length).toBeGreaterThan(0)
    // Under the zone-string classifier every one of these joins the VO2max side, the threshold side empties and the
    // inversion is invisible. By row they stay threshold work.
    for (const s of thr) { s.zone = 'Zone 5'; s.pace_target = '3:00–3:10 /km' }
    expect(ordering(broken, TENK_GOAL).length).toBeGreaterThan(0)
  })

  it('FALSIFICATION: a threshold session priced faster than every VO2max-class session still fires', () => {
    const p = gen(TENK_GOAL)
    expect(ordering(p, TENK_GOAL)).toEqual([])
    const broken = JSON.parse(JSON.stringify(p)) as Plan
    const thr = sessions(broken).filter(s => s.type === 'quality' && s.stimulus !== 'race_pace' && catalogueRowFor(s)?.category === 'threshold' && s.pace_target)
    expect(thr.length, 'fixture has no threshold session').toBeGreaterThan(0)
    // It reads `Zone 4` (an anchored T band): under the old zone-string classifier it sat on the VO2max side and this
    // inversion was invisible. Classified by its row, it is threshold work and the inversion is caught.
    expect(thr.some(s => s.zone === 'Zone 4')).toBe(true)
    for (const s of thr) s.pace_target = '3:00–3:10 /km'
    expect(ordering(broken, TENK_GOAL).length).toBeGreaterThan(0)
  })
})
