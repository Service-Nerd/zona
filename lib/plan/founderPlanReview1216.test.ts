// FOUNDER-PLAN-REVIEW-01 — the Coaching Board sitting of 2026-12-16 on five defects found in a dry run of a real
// London plan (docs/decisions/coaching-2026-12-16-founder-plan-review.md). One arm per ruling, on that runner's own
// wizard inputs: a dateless 10K benchmark, so no benchmark date ages under §10, and the start and "today" are both
// handed to the engine.
import { describe, it, expect } from 'vitest'
import { generateRulePlan } from './ruleGeneration'
import { gateViolations } from '@/lib/engine/gate'
import { applyDeloadReturnCap } from '@/lib/engine/planner/deloadReturnCap'
import { bandForAnchors, anchorsForQualityPrescription } from './anchorBand'
import { catalogueRowFor } from './catalogueLink'
import { buildFallbackPace } from './runnerPace'
import { isLongRun } from './sessionRole'
import { longRunTimeCapMins } from './longRunTimeCap'
import { paceGuide } from '@/lib/engine/verifier/formulas'
import type { PaceGuide } from './paceBands'
import type { GeneratorInput, Plan, Session, Week } from '@/types/plan'

const LONDON = {
  athlete_name: 'Test', race_name: 'Spring Marathon', age: 44, goal: 'time_target', target_time: '4:00:00',
  max_hr: 185, max_hr_source: 'user_confirmed', resting_hr: 48, terrain: 'road',
  benchmark: { type: 'race', distance_km: 10, time: '0:53:00', benchmark_date_unknown: 'declared' },
  race_date: '2027-04-24', race_distance_km: 42.2, training_age: '2-5yr', days_available: 4,
  current_weekly_km: 35, longest_recent_run_km: 18, days_cannot_train: ['monday', 'wednesday', 'saturday'],
  user_declared_level: 'experienced', preferred_long_run_day: 'sun', recent_quality_training: 'regular',
  hard_session_relationship: 'love',
} as unknown as GeneratorInput
// Lazy, so a generation that throws fails the arm that reaches it rather than the whole file's collection.
let cached: Plan | null = null
const london = (): Plan => (cached ??= generateRulePlan(LONDON, 'paid', '2026-12-21', undefined, '2026-12-16'))
const sessions = (p: Plan): Session[] => p.weeks.flatMap(w => Object.values(w.sessions ?? {}).filter((s): s is Session => !!s))
const errors = (p: Plan, i: GeneratorInput) => gateViolations(p, i, 'saved').filter(v => v.severity === 'error')

describe('FOUNDER-PLAN-REVIEW-01', () => {
  it('the plan carries no error and no week-2 recovery week', () => {
    expect(errors(london(), LONDON)).toEqual([])
    expect(gateViolations(london(), LONDON, 'saved').map(v => v.code)).not.toContain('INV-PLAN-MIN-LOADING-BLOCK')
  })

  it('Q1 (§84 Am. 2): a progressive tempo is banded from its threshold anchor, not the zone table', () => {
    const pt = sessions(london()).filter(s => s.catalogue_id === 'progressive_tempo')
    expect(pt.length, 'fixture reaches no progressive tempo').toBeGreaterThan(0)
    const runner = { maxHr: 185, restingHr: 48, vdot: london().meta.vdot_training_anchor ?? null }
    for (const s of pt) {
      expect(anchorsForQualityPrescription(catalogueRowFor(s))).toEqual(['T'])
      expect(s.hr_target).toBe(bandForAnchors(['T'], runner)!.hr)
      expect(s.zone).not.toBe('Zone 3')
    }
    // The checker sees the row now: put the zone-table band back and it fires.
    const broken: Plan = JSON.parse(JSON.stringify(london()))
    const victim = sessions(broken).find(s => s.catalogue_id === 'progressive_tempo')!
    victim.hr_target = '144–158 bpm'
    expect(gateViolations(broken, LONDON, 'saved').map(v => v.code)).toContain('INV-PLAN-HR-MATCHES-PACE')
  })

  it('Q2 (§119 Am. 2): when the held search is infeasible, §95 yields before a week-2 recovery week', () => {
    const deloads = london().weeks.filter(w => w.type === 'deload').map(w => w.n)
    // The legacy walk's {2,6,10}; the held search finds nothing; released, it finds {4,7,10}. Same count (Willy's
    // bound), no loading run longer than the walk's (Sims's).
    expect(deloads).toEqual([4, 7, 10])
  })

  it('Q3 (§94 Am. 8): the week after a §47 step-back stays inside §2 over the higher of the two weeks before', () => {
    expect(gateViolations(london(), LONDON, 'saved').filter(v => v.code === 'INV-PLAN-DELIVERED-RAMP')).toEqual([])
    // Constructed: 57 / 55 (step-back) / 66 → the third week is trimmed on its easy runs only.
    const pace = { minPerKmEasy: 7 } as PaceGuide
    const s = (km: number, extra: Partial<Session> = {}): Session => ({ type: 'easy', label: 'Easy run', distance_km: km, duration_mins: km * 7, ...extra } as Session)
    const wk = (n: number, lr: number, easy: number): Week => ({
      n, phase: 'peak', type: 'normal', weekly_km: lr + 2 * easy + 8,
      sessions: { sun: s(lr, { role: 'long_run', label: 'Long run' }), thu: s(8, { type: 'quality', label: 'Tempo' }), tue: s(easy), fri: s(easy) },
    } as unknown as Week)
    const weeks = [wk(1, 29, 10), wk(2, 24, 11.5), wk(3, 30, 14)]
    applyDeloadReturnCap(weeks, pace, 5, new Set([2]), false, 0)
    const km = (w: Week) => Object.values(w.sessions).reduce((a, x) => a + (x?.distance_km ?? 0), 0)
    expect(km(weeks[2])).toBeLessThanOrEqual(Math.max(km(weeks[0]), km(weeks[1])) * 1.1 + 0.5)
    expect(weeks[2].sessions.sun!.distance_km).toBe(30)           // never the long run
    expect(weeks[2].sessions.thu!.distance_km).toBe(8)            // never the quality
    // All or nothing: where the LONG RUN carries the rise, easy runs cannot reach the bound and the week is left as
    // built (a part-way trim moved §111's refusal line for 24 low-base marathon cases and fixed none of them).
    const lrDriven = [wk(1, 20, 7), wk(2, 16, 7), wk(3, 28, 7)]
    applyDeloadReturnCap(lrDriven, pace, 5, new Set([2]), false, 0)
    expect(lrDriven[2].sessions.tue!.distance_km).toBe(7)
    expect(lrDriven[2].sessions.fri!.distance_km).toBe(7)
    // Never on a week followed by a deload: the deload keeps the cut it was placed with (§3).
    const beforeDeload = [wk(1, 29, 10), wk(2, 24, 11.5), wk(3, 30, 14), { ...wk(4, 20, 8), type: 'deload' } as Week]
    applyDeloadReturnCap(beforeDeload, pace, 5, new Set([2]), false, 0)
    expect(beforeDeload[2].sessions.tue!.distance_km).toBe(14)
    // Never a cliff: if the trim would leave the next loading week more than §2's 10% above it, the week is left as
    // built rather than moving the jump a week later.
    const cliff = [wk(1, 29, 10), wk(2, 24, 11.5), wk(3, 30, 14), wk(4, 32, 15)]
    applyDeloadReturnCap(cliff, pace, 5, new Set([2]), false, 0)
    expect(cliff[2].sessions.tue!.distance_km).toBe(14)
  })

  it('Q4 (§24 Am. 2): a long run that stops at the race time cap meets the floor, so a time goal keeps its plan', () => {
    expect(london().meta.volume_profile).toBe('build')
    expect(london().meta.volume_constraint_note ?? '').not.toMatch(/get you round/)
    const peakLr = Math.max(...london().weeks.filter(w => w.phase === 'peak').flatMap(w => Object.values(w.sessions)
      .filter((x): x is Session => !!x && isLongRun(x)).map(x => x.distance_km ?? 0)))
    // §24 Am. 2's floor for this runner, derived: the race cap at the easy pace the plan's own VDOT anchors give (what
    // the checker prices it at), less the rounding step. Not the peak run's own pace: it carries marathon-pace segments.
    const easyPace = paceGuide(london().meta.vdot_training_anchor!, london().meta.vdot!).easy
    const floor = Math.min(0.75 * 42.2, longRunTimeCapMins({ ...LONDON, injury_history: [] }) / easyPace) - 0.5
    expect(floor).toBeGreaterThan(29.5)
    expect(peakLr).toBeGreaterThanOrEqual(floor)
  })

  it('Q4: the checker still fires on a distance-anchored run short of the cap, whatever minutes it carries', () => {
    const broken: Plan = JSON.parse(JSON.stringify(london()))
    for (const w of broken.weeks.filter(x => x.phase === 'peak')) for (const x of Object.values(w.sessions)) {
      if (x && isLongRun(x)) { x.distance_km = Math.min(x.distance_km ?? 25, 25); x.duration_mins = 210 }
    }
    expect(gateViolations(broken, LONDON, 'saved').map(v => v.code)).toContain('INV-PLAN-PEAK-LR-RACE-RATIO')
  })

  it('Q4: an injury ceiling holding the run short is still a shortfall the note names', () => {
    const back = { ...LONDON, injury_history: ['back'] } as GeneratorInput
    const p = generateRulePlan(back, 'paid', '2026-12-21', undefined, '2026-12-16')
    expect(p.meta.volume_profile).toBe('maintenance')
    expect(p.meta.volume_constraint_note ?? '').toMatch(/back injury history/)
  })

  it('Q5 (§84 Am. 4): a beginner has no level-table VDOT estimate, so keeps the zone table', () => {
    expect(buildFallbackPace('beginner').vdotEstimate).toBeUndefined()
    expect(buildFallbackPace('intermediate').vdotEstimate).toBe(35.4)
    // Wizard-shaped (the level DECLARED, not the structural override no production caller sets): no estimate, and
    // every quality session on the zone table's Zone 3.
    const beginner = {
      athlete_name: 'Test', race_name: 'Parkrun', age: 30, goal: 'time_target', target_time: '0:58:00', race_distance_km: 10,
      race_date: '2027-03-20', resting_hr: 58, max_hr: 190, current_weekly_km: 15, longest_recent_run_km: 7,
      training_age: '<6mo', user_declared_level: 'beginner', recent_quality_training: 'none', hard_session_relationship: 'neutral',
      days_available: 3, days_cannot_train: [], preferred_long_run_day: 'sun',
    } as unknown as GeneratorInput
    const p = generateRulePlan(beginner, 'paid', '2026-12-21', undefined, '2026-12-16')
    expect(p.meta.fitness_level).toBe('beginner')
    expect(p.meta.vdot_band_estimate).toBeUndefined()
    const q = sessions(p).filter(x => x.type === 'quality' && x.stimulus !== 'race_pace')
    expect(q.length, 'fixture reaches no quality').toBeGreaterThan(0)
    for (const x of q) expect(x.zone).toBe('Zone 3')
  })
})
