/**
 * §93 Amendment 1 — a time-targeted MARATHON's peak quality slot takes
 * race-specific work (MARATHON-PEAK-ROTATION-01).
 *
 * 🔴 WHAT WAS WRONG. The peak preference was a chain of per-distance `if`s. HM
 * was in it; MARATHON fell through to `threshold`. So `mp_blocks` — whose own
 * `purpose` reads *"Marathon pace away from the long run. Goal pace on fresh
 * legs, so it survives a week the long run does not."* — was selected **0.14
 * times per time-target marathon plan**, reachable only through a SECOND peak
 * quality slot, which only EXPERIENCED runners get (2 per peak week against
 * intermediate's 1). An intermediate marathoner's only midweek race-pace session
 * in an 18-week block was the taper sharpener.
 *
 * ⚠️ ARM 3 IS THE ONE THAT MATTERS, because the filed item's own blocker was
 * §104 firing 3,408 times — and that dissolved when `VARIETY-ELIGIBILITY-01`
 * taught the variety invariant to filter alternatives by fitness. The marathon
 * has no OTHER eligible midweek race-specific peak row, so §104 is satisfied by
 * its own text (*"while another eligible row exists"*). This arm pins that.
 */
import { describe, it, expect } from 'vitest'
import { generateRulePlan } from './ruleEngine'

import { catalogueRowFor } from './catalogueLink'
import { V1_SESSION_CATALOGUE } from './sessionCatalogueData'
import { GENERATION_CONFIG as G } from './generationConfig'
import type { GeneratorInput, Plan, Session } from '@/types/plan'
import { gateViolations } from '@/lib/engine/gate'

const TODAY = '2026-10-12'
const race = (w: number) =>
  new Date(new Date(TODAY + 'T00:00:00Z').getTime() + w * 7 * 86_400_000).toISOString().slice(0, 10)

const marathon = (fitness: string, weeks = 18): GeneratorInput => ({
  athlete_name: 'A', race_name: 'R', primary_metric: 'distance',
  race_distance_km: 42.195, goal: 'time_target', target_time: '3:15:00',
  current_weekly_km: 60, longest_recent_run_km: 28,
  // §120 Am. 4 (2026-12-10): unbenchmarked, a 3:15 goal is past this runner's estimated CV and goal pace is withheld.
  // An undated 41:00 10K supports it (a 2.0% gap, inside §120 Am. 2's line), so §93's race-specific peak is what is tested.
  benchmark: { type: 'race', distance_km: 10, time: '0:41:00' },
  race_date: race(weeks), plan_start: TODAY,
  days_available: 5, age: 38, resting_hr: 55, max_hr: 184,
  training_age: '5yr+', fitness_level: fitness,
  recent_quality_training: 'regular', hard_session_relationship: 'neutral',
  injury_history: [],
} as unknown as GeneratorInput)

const peakQuality = (p: Plan): Session[] => p.weeks
  .filter(w => w.n >= 1 && w.phase === 'peak' && w.type !== 'deload')
  .flatMap(w => Object.values(w.sessions).filter((s): s is Session => s?.type === 'quality'))

const raceSpecific = (ss: Session[]) =>
  ss.filter(s => catalogueRowFor(s, V1_SESSION_CATALOGUE)?.category === 'race_specific')

describe('§93 Am.1 — the marathon peak takes race-specific quality', () => {
  it('MARATHON is in the config list and 50K/100K deliberately are not', () => {
    const list = G.TIME_TARGET_PEAK_RACE_SPECIFIC_DISTANCES as readonly string[]
    expect(list).toContain('MARATHON')
    expect(list).toContain('HM')
    // Nothing in the measurement spoke to the ultras; extending on symmetry
    // alone is the mistake the filed item made.
    expect(list).not.toContain('50K')
    expect(list).not.toContain('100K')
  })

  it('an INTERMEDIATE time-target marathoner gets race-specific peak quality', () => {
    // The cohort the change exists for: one peak quality slot per week, which
    // used to go to threshold, so mp_blocks was unreachable.
    const p = generateRulePlan(marathon('intermediate'), 'paid', TODAY, undefined, TODAY)
    const q = peakQuality(p)
    expect(q.length).toBeGreaterThan(0)
    expect(raceSpecific(q).length).toBeGreaterThan(0)
  })

  it('an EXPERIENCED one does too, and the plan still validates', () => {
    const input = marathon('experienced')
    const p = generateRulePlan(input, 'paid', TODAY, undefined, TODAY)
    expect(raceSpecific(peakQuality(p)).length).toBeGreaterThan(0)
    expect(gateViolations(p, input, 'saved').filter(v => v.severity === 'error')).toEqual([])
  })

  it('ARM 3 — §104 does NOT fire: the marathon has no other eligible midweek row', () => {
    for (const fit of ['intermediate', 'experienced']) {
      const input = marathon(fit)
      const p = generateRulePlan(input, 'paid', TODAY, undefined, TODAY)
      const codes = gateViolations(p, input, 'saved').map(v => v.code)
      expect(codes, fit).not.toContain('INV-PLAN-RACE-SPECIFIC-VARIETY')
    }
  })

  it('a FINISH-goal marathoner is untouched — race-specific is a time-target tool', () => {
    // CD-2 / §80. The gate is `isTimeTarget`, and this is the direction that
    // would be invisible: prescribing goal-pace work to a runner with no goal.
    const input = { ...marathon('intermediate'), goal: 'finish', target_time: undefined } as unknown as GeneratorInput
    const p = generateRulePlan(input, 'paid', TODAY, undefined, TODAY)
    expect(raceSpecific(peakQuality(p)).length).toBe(0)
  })

  // ── §120 Amendment 1, via HM-PEAK-RACE-SPECIFIC-GAP-01 ──────────────────────
  //
  // 🥇 THAT ITEM WAS NOT A DEFECT. It was filed on this invariant's own 20.1% HM
  // debt, and the RCA found §120 Am.1 (shipped 2026-09-22) describing the
  // behaviour in as many words: past CV the `hm_pace_intervals` row is "not
  // offered at all and the slot falls through the selector to other work". The
  // amendment had already costed it — 30.0% of grid sessions lose the row.
  // Measured: the entire 576-plan set is runners whose goal pace is faster than
  // their CV, e.g. a 1:55 half (5:27/km) off a 27:30 5K (5:30/km).
  const hmPastCv = (fitness: string): GeneratorInput => ({
    athlete_name: 'A', race_name: 'R', primary_metric: 'distance',
    race_distance_km: 21.1, goal: 'time_target', target_time: '1:55:00',
    current_weekly_km: 20, longest_recent_run_km: 8,
    race_date: race(16), plan_start: TODAY,
    days_available: 4, age: 35, resting_hr: 55, max_hr: 184,
    fitness_level: fitness, recent_quality_training: 'occasional',
    hard_session_relationship: 'neutral', injury_history: [],
    // The benchmark is what makes the goal implausible, and it is the whole
    // discriminator: with no benchmark the engine has no CV to bound against and
    // 0 of 864 such plans lose the row.
    benchmark: { type: 'race', distance_km: 5, time: '0:27:30', benchmark_date: '2026-04-01' },
  } as unknown as GeneratorInput)

  it('§120 Am.1 — the withholding is STAMPED, so it is observable', () => {
    const input = hmPastCv('intermediate')
    const p = generateRulePlan(input, 'paid', TODAY, undefined, TODAY)
    // Goal 5:27/km off a 27:30 5K: past CV, so the HM anchor is withheld.
    expect(p.meta.hm_goal_anchor_withheld).toBe(true)
    // And the consequence the amendment describes: no race-specific peak quality.
    expect(raceSpecific(peakQuality(p)).length).toBe(0)
    // Which the invariant must NOT report, because doctrine withheld the row.
    expect(gateViolations(p, input, 'saved').map(v => v.code))
      .not.toContain('INV-PLAN-PEAK-RACE-SPECIFIC-REACHED')
  })

  it('ARM 4 — the exemption is FITNESS-AWARE, and the first cut was twice too wide', () => {
    // 🔴 Measured: 1,152 plans carried the stamp and 576 of them had race-specific
    // peak work anyway — all beginners, using `beginner_goal_pace_blocks`, which is
    // anchored `goal` not `HM` and survives the withholding. Exempting them would
    // have dropped 20% of the examined population for a reason that does not apply
    // to them. This arm is why the exemption counts SURVIVING ROWS per fitness band.
    //
    // §120 Am. 2 (2026-10-27): the engine now withholds the `goal` anchor too, past the 5% line, so a benchmarked
    // beginner past CV has NO surviving row and is exempt. The fitness-aware count still matters for every STORED plan
    // that carries only the HM stamp, so it is proven on this plan with the new stamp removed.
    const input = hmPastCv('beginner')
    const p = generateRulePlan(input, 'paid', TODAY, undefined, TODAY)
    expect(p.meta.hm_goal_anchor_withheld).toBe(true)
    expect(p.meta.goal_pace_withheld).toBeDefined()
    expect(raceSpecific(peakQuality(p)).length).toBe(0)
    expect(gateViolations(p, input, 'saved').map(v => v.code)).not.toContain('INV-PLAN-PEAK-RACE-SPECIFIC-REACHED')
    // A legacy plan: HM stamp only. The beginner's goal-anchored row "survives", so the plan is still REQUIRED to
    // have race-specific peak work, and it has none. If this goes green the exemption has widened to "any stamp".
    const legacy = JSON.parse(JSON.stringify(p))
    delete legacy.meta.goal_pace_withheld
    expect(gateViolations(legacy, input, 'saved').map(v => v.code)).toContain('INV-PLAN-PEAK-RACE-SPECIFIC-REACHED')
  })

  it('the invariant fires when the category is absent', () => {
    const input = marathon('intermediate')
    const p = generateRulePlan(input, 'paid', TODAY, undefined, TODAY)
    // Re-point every peak quality session at a THRESHOLD row, which is exactly
    // what the engine produced before this amendment.
    //
    // ⚠️ DELETING `catalogue_id` DOES NOT WORK and that is worth recording:
    // `catalogueRowFor` falls back to a LABEL match (ADR-018's legacy path), so
    // an id-less race-specific session still resolves to its row and the arm
    // stayed green. The first version of this test asserted exactly that and
    // passed for the wrong reason.
    for (const w of p.weeks) {
      if (w.n < 1 || w.phase !== 'peak' || w.type === 'deload') continue
      for (const s of Object.values(w.sessions)) {
        if (s?.type !== 'quality') continue
        ;(s as { catalogue_id?: unknown }).catalogue_id = 'threshold_ladder'
        ;(s as { label?: unknown }).label = 'Threshold ladder'
      }
    }
    expect(gateViolations(p, input, 'saved').map(v => v.code))
      .toContain('INV-PLAN-PEAK-RACE-SPECIFIC-REACHED')
  })
})
