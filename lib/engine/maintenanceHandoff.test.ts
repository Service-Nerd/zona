import { NOTE_SOURCES } from '@/lib/engine/explain/noteSources'
import { planRationaleNotes } from '@/lib/plan/planRationale'
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createMaintenancePlan, maintenanceHandoffBlocked } from './maintenanceHandoff'
import { generateMaintenanceBlock, aggregatePlanResponse, inferActualRunCadence, inferRunDaysPerWeek } from '@/lib/plan/maintenance'
import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import { generateMarketingPlan } from '@/lib/marketing/marketingPlan'
import { MARKETING_PLANS } from '@/lib/marketing/plans'
import type { Plan } from '@/types/plan'

/**
 * ADR-027 B4b — the maintenance handoff moved out of `app/api/maintenance-block/route.ts` unchanged. The expected
 * block is built from `generateMaintenanceBlock` with §75's layers worked out BY HAND for this fixture, never by a
 * copy of the derivation, so a drift in the engine's derivation is visible here.
 */
const BASE = generateMarketingPlan(MARKETING_PLANS.find(p => p.slug === 'sub-4-hour-marathon-plan')!).plan
const RESULT = { finish_time: '3:58:12', distance_km: 42.2, outcome: 'goal_hit' }
const finished = (): Plan => {
  const plan = structuredClone(BASE)
  const race = plan.weeks.findLast(w => w.type === 'race')!
  ;(race as any).result_embedded = { ...RESULT }
  ;(plan.meta as any).injury_history = ['knee']
  plan.meta.race_name = 'Spring Marathon'
  return plan
}
const NOW = new Date('2026-12-05T09:00:00.000Z')

describe('ADR-027 B4b — createMaintenancePlan is the route\'s old handoff', () => {
  it('builds the §75 block from the layers the route used to derive, and leaves the race plan alone', () => {
    const plan = finished()
    const frozen = JSON.stringify(plan)
    // 'complete' is the status the product writes; one run is under the cadence floor, so cadence falls back.
    const completions = [{ rpe: 8, fatigue_tag: 'heavy', week_n: 3, session_day: 'tue', status: 'complete' }]
    const out = createMaintenancePlan({ plan, completions, recoverySuppressed: true, requestedIntent: 'stay_sharp', now: NOW })
    expect(out.ok).toBe(true)
    if (!out.ok) return
    expect(JSON.stringify(plan), 'the stored race plan is never mutated').toBe(frozen)

    // §75 Layer 1 by hand: the median of base-phase non-deload weeks, floored.
    const vols = plan.weeks.filter(w => w.phase === 'base' && (w as any).type !== 'deload' && (w.weekly_km ?? 0) > 0)
      .map(w => w.weekly_km!).sort((a, b) => a - b)
    expect(vols.length, 'the fixture must exercise the base-phase branch').toBeGreaterThan(0)
    const baseWeeklyKm = Math.max(vols[Math.floor(vols.length / 2)], GENERATION_CONFIG.POST_RACE_MAINTENANCE_BLOCK.MIN_BASE_KM_FLOOR)
    // One completion is too few to trust, so cadence falls back to the plan's own.
    expect(inferActualRunCadence(plan.weeks, completions, GENERATION_CONFIG.POST_RACE_MAINTENANCE_BLOCK.ACTUAL_CADENCE_MIN_COMPLETED_RUNS)).toBeNull()
    const daysAvailable = inferRunDaysPerWeek(plan.weeks) ?? plan.meta.days_available ?? 4
    const race = plan.weeks.findLast(w => w.type === 'race')!

    const expected = generateMaintenanceBlock({
      raceResult: RESULT as never, lastRaceWeek: race, baseWeeklyKm, raceDistanceKm: plan.meta.race_distance_km,
      daysAvailable, trainingDays: undefined, injuryHistory: ['knee'], planResponse: aggregatePlanResponse(completions),
      recoverySuppressed: true, intent: 'stay_sharp',
    })
    expect(out.plan.weeks).toEqual(expected)
    expect(out.weeksAdded).toBe(expected.length)
    expect(expected.length, 'a real block must come back').toBeGreaterThan(0)
    expect(out.plan.weeks[0].n, 'week_n continues the race plan\'s sequence').toBe(race.n + 1)
    expect(out.raceResult).toEqual(RESULT)

    expect(out.plan.meta).toMatchObject({
      plan_kind: 'maintenance', race_name: 'After Spring Marathon', race_date: '',
      source_race_name: plan.meta.race_name, source_base_weekly_km: baseWeeklyKm, source_run_days_per_week: daysAvailable,
      source_injured: true, source_race_distance_km: plan.meta.race_distance_km, source_race_date: plan.meta.race_date,
      source_race_outcome: 'goal_hit', source_finish_time: '3:58:12', last_updated: NOW.toISOString(),
    })
  })

  it('the result\'s own intent wins over the request\'s; an unknown intent is tick_over', () => {
    const args = { completions: [], recoverySuppressed: false, now: NOW }
    const weeksFor = (embedded: string | undefined, requested: unknown) => {
      const plan = finished()
      if (embedded) (plan.weeks.findLast(w => w.type === 'race') as any).result_embedded.maintenance_intent = embedded
      const out = createMaintenancePlan({ ...args, plan, requestedIntent: requested })
      if (!out.ok) throw new Error(out.reason)
      return out.plan.weeks
    }
    const rest = weeksFor(undefined, 'rest'), sharp = weeksFor(undefined, 'stay_sharp'), tick = weeksFor(undefined, 'tick_over')
    expect(rest, 'the three intents must build different blocks, or this arm proves nothing').not.toEqual(sharp)
    expect(rest).not.toEqual(tick)
    // Saved 'rest' against a requested 'stay_sharp': the saved one wins. Reversed precedence would give stay_sharp.
    expect(weeksFor('rest', 'stay_sharp')).toEqual(rest)
    expect(weeksFor(undefined, 'sprint'), 'an unknown intent is tick_over').toEqual(tick)
  })

  it('reaches the ACTUAL-cadence branch: enough completed runs put the block on the days the runner ran', () => {
    const plan = finished()
    const floor = GENERATION_CONFIG.POST_RACE_MAINTENANCE_BLOCK.ACTUAL_CADENCE_MIN_COMPLETED_RUNS
    // Every committed run in the first build weeks, logged complete, until well over the floor.
    const completions: Array<{ rpe: number | null; fatigue_tag: string | null; week_n: number; session_day: string; status: string }> = []
    for (const w of plan.weeks) {
      for (const [day, sess] of Object.entries(w.sessions as Record<string, { type?: string } | undefined>)) {
        if (sess && ['easy', 'quality', 'long', 'hard', 'recovery'].includes(String(sess.type))) {
          completions.push({ rpe: 5, fatigue_tag: null, week_n: w.n, session_day: day, status: 'complete' })
        }
      }
      if (completions.length >= floor * 2) break
    }
    const cadence = inferActualRunCadence(plan.weeks, completions, floor)
    expect(cadence, 'the fixture must clear the cadence floor').not.toBeNull()
    const out = createMaintenancePlan({ plan, completions, recoverySuppressed: false, now: NOW })
    expect(out.ok).toBe(true)
    if (!out.ok) return
    expect(out.plan.meta.source_run_days_per_week).toBe(cadence!.daysPerWeek)
    const days = new Set(out.plan.weeks.flatMap(w => Object.entries(w.sessions as Record<string, { type?: string } | undefined>)
      .filter(([, s]) => s && s.type && s.type !== 'rest').map(([d]) => d)))
    for (const d of Array.from(days)) expect(cadence!.dayKeys, `a run on ${d}, which the runner never ran`).toContain(d)
  })

  it('refuses with the reason the route answers', () => {
    const args = { completions: [], recoverySuppressed: false, now: NOW }
    const unlogged = structuredClone(BASE)
    expect(createMaintenancePlan({ ...args, plan: unlogged })).toEqual({ ok: false, reason: 'no_result' })
    const noRace = structuredClone(BASE)
    noRace.weeks = noRace.weeks.filter(w => w.type !== 'race')
    expect(createMaintenancePlan({ ...args, plan: noRace })).toEqual({ ok: false, reason: 'no_race_week' })
    const done = createMaintenancePlan({ ...args, plan: finished() })
    expect(done.ok && createMaintenancePlan({ ...args, plan: done.plan })).toEqual({ ok: false, reason: 'already_maintained' })
    // The pre-check answers the same three, and null when the handoff can run.
    expect(maintenanceHandoffBlocked(unlogged)).toBe('no_result')
    expect(maintenanceHandoffBlocked(noRace)).toBe('no_race_week')
    expect(done.ok && maintenanceHandoffBlocked(done.plan)).toBe('already_maintained')
    expect(maintenanceHandoffBlocked(finished())).toBeNull()
  })

  it('the route refuses before its reads, raises the handoff, and no longer derives or assembles the plan', () => {
    const src = readFileSync(join(__dirname, '..', '..', 'app', 'api', 'maintenance-block', 'route.ts'), 'utf8')
      .replace(/^\s*\/\/.*$/gm, '')
    expect(src).toMatch(/createMaintenancePlan\(\{/)
    expect(src).toMatch(/import \{[^}]*\bcreateMaintenancePlan\b[^}]*\bmaintenanceHandoffBlocked\b[^}]*\} from .@\/lib\/engine./)
    expect(src).not.toMatch(/generateMaintenanceBlock\(|inferActualRunCadence\(|plan_kind:|findLastIndex\(|result_embedded/)
    // The order the route always had: no completion or health read on a refusal.
    const pre = src.indexOf('maintenanceHandoffBlocked(plan)')
    expect(pre).toBeGreaterThan(0)
    expect(pre).toBeLessThan(src.indexOf("from('session_completions')"))
    expect(pre).toBeLessThan(src.indexOf("from('health_daily_samples')"))
  })
})

const zoneText = (p: Plan) => p.weeks.flatMap(w => Object.values(w.sessions)).filter(Boolean)
  .filter(s => s!.zone === 'Zone 2' || / — Zone 2$/.test(s!.label ?? '') || /Zone 2/.test([s!.detail ?? '', ...(s!.coach_notes ?? [])].join(' '))).length

describe('ZONE-TEXT-NO-ZONES-01 — the maintenance block drops "Zone 2" only where the race plan had no zones', () => {

  it('🔴 a race plan stored before hr_derived_max existed, with HR targets, keeps its zones', () => {
    const plan = finished()
    delete (plan.meta as any).hr_derived_max
    expect(plan.weeks.some(w => Object.values(w.sessions).some(s => s?.hr_target))).toBe(true)
    const out = createMaintenancePlan({ plan, completions: [], recoverySuppressed: false, now: NOW })
    expect(out.ok && zoneText(out.plan)).toBeGreaterThan(0)
  })

  it('a race plan with no zones at all gets a maintenance block with none', () => {
    const plan = finished()
    delete (plan.meta as any).hr_derived_max; delete (plan.meta as any).max_hr
    // As the engine emits a no-zones plan: no target, no zone, no zone label (stripZonesWithoutAMax ran).
    for (const w of plan.weeks) for (const s of Object.values(w.sessions)) if (s) { delete (s as any).hr_target; delete (s as any).zone; s.label = (s.label ?? '').replace(/ — Zone 2$/, '') }
    const out = createMaintenancePlan({ plan, completions: [], recoverySuppressed: false, now: NOW })
    expect(out.ok).toBe(true)
    if (out.ok) expect(zoneText(out.plan)).toBe(0)
  })
})

describe('ZONE-TEXT-NO-ZONES-01 — a no-max race plan stored before the strip shipped', () => {
  it('🔴 zone labels with no HR target are the defect, not evidence: its maintenance block carries no Zone 2', () => {
    const plan = finished()
    delete (plan.meta as any).hr_derived_max; delete (plan.meta as any).max_hr
    for (const w of plan.weeks) for (const s of Object.values(w.sessions)) if (s) {
      delete (s as any).hr_target
      if (s.type === 'easy') { s.zone = 'Zone 2'; s.label = `${(s.label ?? '').replace(/ — Zone 2$/, '')} — Zone 2` }
    }
    const out = createMaintenancePlan({ plan, completions: [], recoverySuppressed: false, now: NOW })
    expect(out.ok).toBe(true)
    if (out.ok) expect(zoneText(out.plan)).toBe(0)
  })
})

describe('B5-NOTE-TRUTH-JUDGED-01 — the maintenance block does not inherit notes about the race plan\'s weeks', () => {
  it('drops the ramp, early-recovery and runway notes, and the time-trial promise', () => {
    const plan = finished()
    Object.assign(plan.meta as any, {
      load_residual_note: 'Week 7 rises about 18%, above the 10% weekly growth we normally allow.', load_residual_week: 7,
      short_opening_block_note: 'Week 3 is an early recovery week.', short_opening_block_weeks: [3],
      uncovered_runway_note: 'You have 6 weeks before this plan starts.', uncovered_runway_weeks: 6,
      hr_assumption_note: 'Max HR (186 bpm) is the highest your device has recorded, not a measured maximum: if you have never run flat out wearing it, your true max is likely higher. The 5K time trial in your recalibration weeks will sharpen this.',
    })
    const out = createMaintenancePlan({ plan, completions: [], recoverySuppressed: false, now: NOW })
    expect(out.ok).toBe(true)
    if (!out.ok) return
    const m = out.plan.meta as any
    for (const k of ['load_residual_note', 'load_residual_week', 'short_opening_block_note', 'short_opening_block_weeks', 'uncovered_runway_note', 'uncovered_runway_weeks']) expect(m[k], k).toBeUndefined()
    expect(m.hr_assumption_note).toMatch(/likely higher\.$/)
  })

  it('drops every race-plan note but the two about the runner (zones, terrain)', () => {
    const plan = finished()
    const notes = NOTE_SOURCES.map(n => n.note)
    for (const n of notes) (plan.meta as any)[n] = `race-plan ${n}`
    const out = createMaintenancePlan({ plan, completions: [], recoverySuppressed: false, now: NOW })
    if (!out.ok) throw new Error('fixture: handoff refused')
    const m = out.plan.meta as any
    expect(notes.filter(n => m[n] !== undefined).sort()).toEqual(['hr_assumption_note', 'terrain_effort_note'])
  })

  // The drop list restated as a literal, so a key removed from the producer's list goes red here; and the records
  // that stay are checked WHOLE, because round 3 split the prep-time trio by dropping one key of it.
  it('drops the runner-facing text and the race-week pointers, and keeps every record whole', () => {
    const plan = finished()
    const dropped = ['plan_intro', 'coach_intro', 'notes', 'confidence_risks', 'early_quality_onset', 'onset_yield',
      'load_residual_week', 'short_opening_block_weeks', 'uncovered_runway_weeks', 'intensity_reentry_weeks']
    const kept = { prep_time_status: 'warned', prep_time_warning: 'w', prep_time_alternatives: ['a'],
      goal_pace_withheld: true, goal_pace_reach: { pct: 9 }, difficulty_band: 'demanding', intensity_reentry_active: true }
    for (const k of dropped) (plan.meta as any)[k] = 'x'
    Object.assign(plan.meta as any, kept)
    const out = createMaintenancePlan({ plan, completions: [], recoverySuppressed: false, now: NOW })
    if (!out.ok) throw new Error('fixture: handoff refused')
    const m = out.plan.meta as any
    expect(dropped.filter(k => k in m)).toEqual([])
    for (const [k, v] of Object.entries(kept)) expect(m[k], k).toEqual(v)
  })

  // Judged by what the RUNNER SEES, not by the register the producer iterates (a checker sharing the producer's list is
  // blind to a note the list leaves out): the "Why this plan" tiles and the two intro cards.
  it('the runner sees no race-plan rationale or intro on the maintenance block', () => {
    const plan = finished()
    for (const n of NOTE_SOURCES.map(n => n.note)) (plan.meta as any)[n] = `race-plan ${n}`
    Object.assign(plan.meta as any, { early_quality_onset: true, onset_yield: { effective: 6, bound: 4 }, plan_intro: 'race intro', coach_intro: 'race coach intro' })
    expect(planRationaleNotes(plan.meta).length, 'fixture: the race plan must render rationale').toBeGreaterThan(1)
    const out = createMaintenancePlan({ plan, completions: [], recoverySuppressed: false, now: NOW })
    if (!out.ok) throw new Error('fixture: handoff refused')
    const m = out.plan.meta as any
    expect(planRationaleNotes(out.plan.meta).map(n => n.text)).toEqual(['race-plan terrain_effort_note'])
    expect([m.plan_intro, m.coach_intro]).toEqual([undefined, undefined])
  })
})
