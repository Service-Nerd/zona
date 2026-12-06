import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { generateRulePlan } from './ruleEngine'

import { hasGoalGapSentence } from './goalPaceReach'
import type { GeneratorInput } from '@/types/plan'
import { gateViolations } from '@/lib/engine/gate'

/**
 * SC-06 / CD-16 — the pace inversion.
 *
 * Goal pace comes from the runner's stated target time; interval pace from
 * their measured benchmark VDOT. When the target is ambitious enough, goal pace
 * OVERTAKES interval pace. In the audit's traced plan:
 *
 *   goal-pace sessions (W6, W7, W11)  4:30/km, HR ceiling 160
 *   VO2max sessions    (W9, W10)      4:33/km, HR band   160–188
 *
 * The sessions labelled VO2max are prescribed three seconds per kilometre
 * SLOWER than the sessions labelled race pace, while carrying a heart-rate band
 * 28 beats wider at the top. A runner following pace finds the "VO2max" work
 * easier; a runner following heart rate finds the opposite. The plan cannot be
 * executed as written by both metrics.
 *
 * The cause is structural, not a slip, so ANY sufficiently ambitious target
 * produces it. Nothing caught it because every other invariant validates one
 * session in isolation — each session was individually defensible.
 *
 * The board ruled: reconcile the two, or surface the honesty signal, and named
 * §44's difficulty band as the correct surface (already ordinal, already FREE,
 * already exists to say "this is a real ask" without pretending to a
 * probability). INV-PLAN-INTENSITY-ORDERING therefore does not forbid the
 * inversion — it forbids a plan being SILENT about one.
 *
 * Ruling: docs/decisions/coaching-board-2026-08-19-session-catalogue.md
 */

const FROZEN_NOW = new Date('2026-08-20T09:00:00Z')
const PLAN_START = '2026-09-07'

// The audit's Task B profile: 10K PB 48:30, target 44:59 — 21 sec/km beyond
// measured fitness, which is what drives goal pace past interval pace.
/** The pre-§83-Amendment shape: goal-paced (race_pace) work carried the threshold zone whatever its pace. */
function asShipped<P extends { weeks: { sessions: Record<string, unknown> }[] }>(plan: P): P {
  for (const w of plan.weeks) for (const v of Object.values(w.sessions)) for (const s of (Array.isArray(v) ? v : [v]) as Array<{ stimulus?: string; zone?: string } | undefined>) {
    if (s && s.stimulus === 'race_pace') s.zone = 'Zone 3'
  }
  return plan
}

// ⚠️ MOVED TO 5K ON 2026-10-27 (§120 Amendment 2). The original 10K fixture (48:30 → 44:59) is 7% past fitness, so goal
// pace is now WITHHELD and there is no inversion left to declare. The inversion needs a goal faster than interval pace
// that is still INSIDE the 5% line: interval pace sits +1.1% past race fitness at 5K (+4.3% at 10K, a window too narrow
// to rely on), so a 5K goal ~3% past fitness inverts and is still prescribed. The past-the-line case is asserted below.
const STRETCH: GeneratorInput = {
  race_date: '2026-11-29', race_distance_km: 5, goal: 'time_target', target_time: '0:23:06',
  days_available: 4, age: 43, current_weekly_km: 40, longest_recent_run_km: 18,
  resting_hr: 48, max_hr: 188, preferred_long_run_day: 'sun',
  // ⚠️ THE INVERSION NOW LIVES IN A SECONDS-WIDE WINDOW, measured: interval pace is priced from the RAW VDOT and race
  // fitness from the discounted one (3% here, whatever the date), so interval pace sits ~4.6% past race fitness and the
  // §83 inversion appears only between ~4.6% and the 5% line. For this runner that is 23:04–23:10; 23:06 is its centre.
  // §120 Am. 2 made most inversions impossible by withholding the goal pace that caused them.
  benchmark: { type: 'race', distance_km: 5, time: '0:24:00', benchmark_date: '2026-08-10' },
  injury_history: ['Left knee, posterior, recurring'],
}

// Same runner, a target roughly in line with the benchmark. The control: the
// inversion must NOT be declared when it does not exist, or the band becomes
// noise and stops meaning anything.
const REALISTIC: GeneratorInput = { ...STRETCH, target_time: '0:48:00' }

beforeAll(() => {
  vi.useFakeTimers(); vi.setSystemTime(FROZEN_NOW)
  // FOUND, NOT HAND-PICKED (code review): the window moves with the VDOT discount, pace rounding and the 5% line, so
  // the target is searched for at run time. If no target inverts and is still prescribed, the window has closed and
  // that is the finding, not a fixture to retune.
  for (let secs = 23 * 60 + 30; secs >= 21 * 60; secs--) {
    const t = `0:${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`
    const p = generateRulePlan({ ...STRETCH, injury_history: undefined, target_time: t }, 'paid', PLAN_START)
    if (p.meta.goal_beyond_measured_fitness && !p.meta.goal_pace_withheld) { STRETCH.target_time = t; return }
  }
  throw new Error('No 5K goal both inverts against interval pace and sits inside the §120 Am. 2 line: the SC-06 window has closed')
})
afterAll(() => { vi.useRealTimers() })

describe('SC-06 — cross-session intensity ordering', () => {
  it('an ambitious target is declared, not hidden', () => {
    const plan = generateRulePlan(STRETCH, 'paid', PLAN_START)
    expect(plan.meta.goal_beyond_measured_fitness).toBe(true)
    expect(plan.meta.difficulty_band).not.toBe('comfortable')
    expect(plan.meta.difficulty_note).toBeTruthy()
    // The note must explain the artefact the runner will actually notice — and the
    // note is priority-ordered. STRETCH carries a knee injury, so RAMP-BOUNCEBACK-01
    // (2026-09-06) correctly caps its volume at the injury cap, which makes the
    // VOLUME ceiling the leading constraint for this runner (constrained_by_inputs
    // outranks goal-beyond-fitness). The race-pace artefact leads for the same
    // ambitious target on a HEALTHY runner, whose volume is not capped — assert it
    // there, where it is genuinely the first thing they notice.
    const healthy = generateRulePlan({ ...STRETCH, injury_history: undefined }, 'paid', PLAN_START)
    expect(healthy.meta.goal_beyond_measured_fitness).toBe(true)
    expect(healthy.meta.difficulty_note!.toLowerCase()).toContain('race-pace')
  })

  it('§120 Am. 2 — past the 5% line there is no goal-pace work to invert, and the declaration is the gap itself', () => {
    const past = generateRulePlan({ ...STRETCH, injury_history: undefined, target_time: '0:21:00' }, 'paid', PLAN_START)
    expect(past.meta.goal_pace_withheld).toBeDefined()
    expect(hasGoalGapSentence(past.meta.difficulty_note), past.meta.difficulty_note).toBe(true)
    expect(gateViolations(past, STRETCH, 'saved').filter(v => v.code === 'INV-PLAN-INTENSITY-ORDERING')).toEqual([])
  })

  it('a realistic target is not flagged (no false positive)', () => {
    const plan = generateRulePlan(REALISTIC, 'paid', PLAN_START)
    expect(plan.meta.goal_beyond_measured_fitness).toBeUndefined()
  })

  it('the declared plan passes validation', () => {
    const plan = generateRulePlan(STRETCH, 'paid', PLAN_START)
    const found = gateViolations(plan, STRETCH, 'saved').filter(v => v.code === 'INV-PLAN-INTENSITY-ORDERING')
    expect(found, found.map(v => v.message).join('\n')).toHaveLength(0)
  })

  it('an UNDECLARED inversion is rejected', () => {
    // The real assertion. Strip the honesty signal and keep the paces — this is
    // precisely the plan that shipped, and it must not validate.
    // GOALPACE-5K-01 (§83 Am., 2026-10-23): the engine now RECONCILES this inversion at the source, giving
    // goal-paced work the zone its pace sits in, so a goal faster than interval pace reads Zone 4–5. The shipped
    // shape (goal-paced work labelled Zone 3) is rebuilt here so the check is still proven against it.
    const plan = asShipped(generateRulePlan(STRETCH, 'paid', PLAN_START))
    const silent = structuredClone(plan)
    delete silent.meta.goal_beyond_measured_fitness
    silent.meta.difficulty_band = 'comfortable'

    const found = gateViolations(silent, STRETCH, 'saved').filter(v => v.code === 'INV-PLAN-INTENSITY-ORDERING')
    expect(found.length).toBeGreaterThan(0)
    expect(found[0].severity).toBe('error')
    expect(found[0].message).toContain('threshold faster than VO2')
  })

  it('the check is genuinely cross-session, not per-session', () => {
    // Guard the premise that makes this invariant a new class: the two sessions
    // it compares are in DIFFERENT weeks. A per-session validator cannot see
    // this defect however carefully it inspects any single session.
    const plan = asShipped(generateRulePlan(STRETCH, 'paid', PLAN_START))
    const quality = plan.weeks.flatMap(w =>
      Object.values(w.sessions)
        .filter(s => s?.type === 'quality' && s.pace_target)
        .map(s => ({ week: w.n, zone: (s!.zone ?? '').toLowerCase() })))

    const vo2Weeks = quality.filter(q => q.zone.includes('zone 4') || q.zone.includes('zone 5')).map(q => q.week)
    const thrWeeks = quality.filter(q => q.zone.includes('zone 3') && !q.zone.includes('zone 4')).map(q => q.week)

    expect(vo2Weeks.length).toBeGreaterThan(0)
    expect(thrWeeks.length).toBeGreaterThan(0)
    // No week contains both bands — so the comparison spans weeks by necessity.
    expect(vo2Weeks.some(w => thrWeeks.includes(w))).toBe(false)
  })
})
