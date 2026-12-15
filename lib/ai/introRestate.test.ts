import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { onScreenFigures, restatedFigures, type ScreenFigure } from './introRestate'
import { buildUserMessage } from './enrich'
import type { Plan, GeneratorInput } from '@/types/plan'

// PLAN-REVEAL-COACH-INTRO-RESTATE-01 (2026-12-15). The coach intro repeated figures already on the plan reveal:
// 9 of 12 live intros did. The founder chose to change the intro's job (the one thing to focus on, not an
// assessment of the plan), and the reveal's figures are handed to the prompt as ON SCREEN. Measured on 5 live plans:
// today's prompt put 9 figures into 4 intros; the new one 4 incidental mentions across 7 intros, never two in one.
// This file holds the detector and the wiring; the model's compliance is measured by `plan_enrich_intro_restated`.

const figs: ScreenFigure[] = [
  { kind: 'weeks', shown: '18 weeks', value: 18 },
  { kind: 'biggest_week', shown: '64km', value: 64 },
  { kind: 'longest_run', shown: '3h 07', value: 3, minutes: 7 },
  { kind: 'days', shown: '4 days', value: 4 },
  { kind: 'current_weekly', shown: '35km', value: 35 },
]

describe('restatedFigures: a figure with its unit, never a bare digit', () => {
  it('finds the founder\'s intro\'s repeats', () => {
    const intro = "You're chasing 4:00 on 4 days a week. Your base is 35 km/week; this plan builds you to 64 km at peak over eighteen weeks."
    expect(restatedFigures(intro, figs).sort()).toEqual(['biggest_week', 'current_weekly', 'days', 'weeks'])
  })
  it('a duration in either spelling', () => {
    expect(restatedFigures('a 3h 07 long run', figs)).toEqual(['longest_run'])
    expect(restatedFigures('a 3:07 long run', figs)).toEqual(['longest_run'])
  })
  it('a whole-hour longest run ("3h"), not a different time or a word starting with h', () => {
    const w = [{ kind: 'longest_run', shown: '3h', value: 3, minutes: 0 }] as ScreenFigure[]
    expect(restatedFigures('your 3h long run', w)).toEqual(['longest_run'])
    expect(restatedFigures('a 3 hour long run', w)).toEqual(['longest_run'])
    expect(restatedFigures('a 3h07 run', figs)).toEqual(['longest_run'])
    expect(restatedFigures('3 hard sessions', w)).toEqual([])
    expect(restatedFigures('3h 45 on the day', w)).toEqual([])
  })
  it('days only as the weekly schedule', () => {
    expect(restatedFigures('four runs a week', figs)).toEqual(['days'])
    expect(restatedFigures('a 4-day week', figs)).toEqual(['days'])
    expect(restatedFigures('take four days easy after the race', figs)).toEqual([])
  })
  it('number words to thirty-nine, hyphenated or spaced', () => {
    const w = [{ kind: 'weeks', shown: '23 weeks', value: 23 }] as ScreenFigure[]
    expect(restatedFigures('over twenty-three weeks', w)).toEqual(['weeks'])
    expect(restatedFigures('over twenty three weeks', w)).toEqual(['weeks'])
    expect(restatedFigures('over twenty weeks', w)).toEqual([])
  })
  it('does not fire on a zone, a goal time, a different number or a word inside a word', () => {
    expect(restatedFigures('Hold Zone 2. Chase 4:00. Run 6 km easy. Someone weeks ago.', figs)).toEqual([])
    expect(restatedFigures('fourteen days', figs)).toEqual([])   // "four" inside "fourteen"
    expect(restatedFigures('164 km', figs)).toEqual([])
  })
})

describe('onScreenFigures: what the reveal shows', () => {
  const plan = {
    meta: { race_distance_km: 42.2 },
    weeks: [20, 30, 25].map((km, i) => ({ n: i + 1, weekly_km: km, sessions: {
      sun: { type: 'easy', role: 'long', distance_km: km / 2, duration_mins: 60 + i * 20 },
    } })),
  } as unknown as Plan
  const input = { days_available: 4, current_weekly_km: 18 } as unknown as GeneratorInput
  it('weeks, biggest week, days and current volume, in the runner\'s units', () => {
    const f = onScreenFigures(plan, input, 'km')
    expect(f.find(x => x.kind === 'weeks')?.shown).toBe('3 weeks')
    expect(f.find(x => x.kind === 'biggest_week')?.value).toBe(30)
    expect(f.find(x => x.kind === 'days')?.value).toBe(4)
    expect(f.find(x => x.kind === 'current_weekly')?.value).toBe(18)
    expect(onScreenFigures(plan, input, 'mi').find(x => x.kind === 'biggest_week')?.shown).toMatch(/mi$/)
  })
})

describe('onScreenFigures follows the reveal\'s own rules', () => {
  it('a staged plan: weeks to the race and the checkpoint target, no biggest week, total or longest run', () => {
    const plan = {
      meta: { race_distance_km: 42.2, staged_race: { race_name: 'M', race_date: '2027-06-01', race_distance_km: 42.2,
        door_km: 30, min_base_km: 25, target_found: true, checkpoint_week: 2, race_weeks: 16, reaches_door: true } },
      weeks: [{ n: 1, date: '2027-01-04', weekly_km: 20, sessions: {} }, { n: 2, date: '2027-01-11', weekly_km: 25, sessions: {} }],
    } as unknown as Plan
    const f = onScreenFigures(plan, { days_available: 3 } as unknown as GeneratorInput, 'km')
    expect(f.map(x => x.kind).sort()).toEqual(['checkpoint_target', 'days', 'weeks'])
    expect(f.find(x => x.kind === 'weeks')?.value).toBe(18)
  })
  it('the biggest week stays when a week has no stated distance (the hero shows it); the total does not', () => {
    const plan = { meta: { race_distance_km: 10 }, weeks: [
      { n: 1, weekly_km: null, sessions: { sun: { type: 'easy', role: 'long', duration_mins: 30 } } },
      { n: 2, weekly_km: 12, sessions: { sun: { type: 'easy', role: 'long', duration_mins: 40, distance_km: 5 } } },
    ] } as unknown as Plan
    const kinds = onScreenFigures(plan, {} as GeneratorInput, 'km').map(x => x.kind)
    expect(kinds).toContain('biggest_week')
    expect(kinds).not.toContain('total')
  })
  it('enrich() measures against the plan the reveal renders, with the foundation weeks on', () => {
    const src = readFileSync(join(process.cwd(), 'lib/ai/enrich.ts'), 'utf8')
    expect(src).toContain('const screenFigures = onScreenFigures(screenPlan ?? plan, input, units)')
    expect(src).toContain('buildUserMessage(plan, input, wantPaidFields, units, screenFigures)')
    expect(src).toContain('restatedFigures(merged.meta.coach_intro, screenFigures)')
    expect(readFileSync(join(process.cwd(), 'lib/ai/enrichEntry.ts'), 'utf8'))
      .toContain('enrich(rulePlan, input, tier, user.id, displayUnits, composedRule)')
  })
})

describe('the prompt: the intro\'s job, and the figures it must not restate', () => {
  const plan = { meta: { race_name: 'T', race_distance_km: 10, race_date: '2027-01-01' },
    weeks: [{ n: 1, phase: 'base', weekly_km: 20, sessions: {} }] } as unknown as Plan
  const input = { race_distance_km: 10, days_available: 4, current_weekly_km: 15, goal: 'finish' } as unknown as GeneratorInput
  const src = readFileSync(join(process.cwd(), 'lib/ai/enrich.ts'), 'utf8')

  it('trial/paid: the ON SCREEN figures are listed; free: not asked for an intro, so not listed', () => {
    const paid = buildUserMessage(plan, input, true, 'km')
    expect(paid).toMatch(/ON SCREEN beside coach_intro .*plan length 1 week.*days a week 4 days.*current weekly volume 15km/)
    expect(buildUserMessage(plan, input, false, 'km')).not.toContain('ON SCREEN')
  })
  it('the brief asks for the one thing to focus on, never an assessment, and carries no example to copy', () => {
    const brief = src.slice(src.indexOf('- coach_intro (when requested)'), src.indexOf('\n', src.indexOf('- coach_intro (when requested)')))
    expect(brief).toContain('the ONE thing this runner should focus on')
    expect(brief).toContain('it is not an assessment of the plan')
    expect(brief).not.toMatch(/2–3 sentences|honest assessment/i)
    expect(brief).not.toMatch(/Not "|Instead "/)   // an example was copied near-verbatim in testing
  })
  it('every intro is measured against the same list the prompt was given', () => {
    const at = src.indexOf('const merged = mergePlan(plan, result.data, tier')
    const block = src.slice(at, at + 700)
    expect(block).toContain("recordOpsEvent('plan_enrich_intro_restated'")
  })
})
