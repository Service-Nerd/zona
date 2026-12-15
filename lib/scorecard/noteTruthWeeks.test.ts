import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { generateRulePlan } from '@/lib/plan/ruleEngine'
import { composePlanWithFoundation } from '@/lib/plan/foundationCompose'
import { NOTE_TRUTH } from './predicates/noteTruth'
import { enrichPlanForRunner } from '@/lib/ai/enrichEntry'
import { withEasyWeeks } from '@/lib/plan/difficultyNoteWeeks'
import type { GeneratorInput, Plan } from '@/types/plan'

// DIFFICULTY-NOTE-WEEKS-01 (Coaching Board, two sittings, + founder's wording, 2026-12-15). The note said "17 weeks
// of training before race week" under a hero of "18 weeks": both true, read as a contradiction. Now it names race
// week after the count, and on a Monday generation, when composition puts one easy foundation week in front, it names
// that too, so its parts always sum to the hero: "1 easy week, then 15 weeks of training, then race week".
//
// Two things a test of the sentence alone would miss, both found by code review:
//   · the scorecard's NT-DIFFICULTY-WEEKS-WRONG found the note by regex, so a reword alone empties its population;
//   · a gap of exactly 7 days (generated on a Monday) is 'auto', so one week the runner sees is not in §44's count.
//   · not every caller generates on the day it composes (stored-plan regeneration), so the clause is written by
//     COMPOSITION, and enrich's meta must not put the bare note back over it.
// So these arms run the ENGINE's note, on the plan COMPOSED the way each caller composes it, through the CHECK.

const START = '2026-04-27'                                  // a Monday: plan_start
const MONDAY_BEFORE = '2026-04-20'                          // generated on a Monday: a 7-day gap, 'auto'
const TUESDAY_BEFORE = '2026-04-21'                         // generated on a Tuesday: a 6-day gap, none
const pred = NOTE_TRUTH.find(p => p.id === 'NT-DIFFICULTY-WEEKS-WRONG')!
const raceIn = (w: number) => new Date(Date.parse(`${START}T00:00:00Z`) + (w * 7 - 1) * 864e5).toISOString().slice(0, 10)
const input = (weeks: number, target: string) => ({
  athlete_name: 'A', race_name: 'H', primary_metric: 'distance', race_distance_km: 21.1, goal: 'time_target',
  target_time: target, current_weekly_km: 35, longest_recent_run_km: 14, days_available: 4, age: 38,
  training_age: '2y+', recent_quality_training: 'regular', user_declared_level: 'intermediate',
  hard_session_relationship: 'neutral', injury_history: [], resting_hr: 52, max_hr: 184,
  plan_start: START, race_date: raceIn(weeks), acknowledged_prep_warning: true,
} as unknown as GeneratorInput)

/** The reveal's plan: generated then composed with the same `today`, as `/api/generate-plan` does. */
function revealed(weeks: number, today: string, target = '1:55:00') {
  const i = input(weeks, target)
  const bare = generateRulePlan(i, 'paid', START, undefined, today)
  return { i, plan: composePlanWithFoundation(bare, i, today, undefined).plan }
}

/** The note's parts: easy weeks + training weeks + race week. */
function parts(note: string) {
  const m = /^(?:Very demanding|Demanding): (?:(\d+) easy weeks?, then )?(\d+) weeks of training, then race week\./.exec(note)
  return m ? { easy: Number(m[1] ?? 0), training: Number(m[2]) } : null
}

// One fixture per sentence: §44 'warn' (Very demanding) and an 'ok' prep inside the comfortable margin (Demanding).
const CASES = [
  { name: 'Very demanding (prep warn)', weeks: 10, lead: 'Very demanding' },
  { name: 'Demanding (tight time goal)', weeks: 13, lead: 'Demanding' },
]

describe.each(CASES)('$name', ({ weeks, lead }) => {
  for (const [day, today, easy] of [['Tuesday', TUESDAY_BEFORE, 0], ['Monday', MONDAY_BEFORE, 1]] as const) {
    it(`generated on a ${day}: the parts sum to the hero, and the check passes the engine's own note`, () => {
      const { i, plan } = revealed(weeks, today)
      const note = plan.meta.difficulty_note ?? ''
      expect(note.startsWith(`${lead}:`), note).toBe(true)
      const p = parts(note)
      expect(p, note).not.toBeNull()
      expect(p!.easy).toBe(easy)
      expect(plan.weeks.filter(w => w.n <= 0)).toHaveLength(easy)
      expect(p!.easy + p!.training + 1).toBe(plan.weeks.length)        // what the hero shows
      expect(pred.test(plan, i)).toBeNull()
    })
  }
})

describe('every path that composes names the easy week', () => {
  it('the bare plan names none: it has none', () => {
    const i = input(10, '1:55:00')
    const bare = generateRulePlan(i, 'paid', START, undefined, MONDAY_BEFORE)
    expect(bare.meta.difficulty_note).toMatch(/^Very demanding: \d+ weeks of training, then race week\. This race usually wants \d+ weeks of training\./)
    expect(pred.test(bare, i)).toBeNull()
  })
  it('generated on the plan start, composed on a Monday (stored-plan regeneration): still named', () => {
    const i = input(10, '1:55:00')
    const plan = composePlanWithFoundation(generateRulePlan(i, 'paid', START, undefined, START), i, MONDAY_BEFORE, undefined).plan
    expect(plan.weeks.filter(w => w.n <= 0)).toHaveLength(1)
    expect(plan.meta.difficulty_note).toMatch(/^Very demanding: 1 easy week, then /)
    expect(pred.test(plan, i)).toBeNull()
  })
  it('composed twice (the deferred foundation route): one clause, not two', () => {
    const { i, plan } = revealed(10, MONDAY_BEFORE)
    const again = composePlanWithFoundation(plan, i, MONDAY_BEFORE, undefined).plan
    expect(again.meta.difficulty_note!.match(/easy week/g)).toHaveLength(1)
  })
  describe('through the generate-plan entry point (enrich spreads the rule plan\'s meta last)', () => {
    const saved = process.env.ANTHROPIC_API_KEY
    beforeAll(() => { delete process.env.ANTHROPIC_API_KEY })
    afterAll(() => { if (saved !== undefined) process.env.ANTHROPIC_API_KEY = saved })
    it('the final plan keeps composition\'s note', async () => {
      const i = input(10, '1:55:00')
      const rulePlan = generateRulePlan(i, 'paid', START, undefined, MONDAY_BEFORE)
      const { plan: composedRule, gapClass, violations } = composePlanWithFoundation(rulePlan, i, MONDAY_BEFORE, undefined)
      const finalPlan = await enrichPlanForRunner({ rulePlan, composedRule, composeViolations: violations, input: i, tier: 'paid',
        userId: 'u-test', displayUnits: 'km', gapClass })
      expect(finalPlan.meta.difficulty_note).toMatch(/^Very demanding: 1 easy week, then /)
      expect(pred.test(finalPlan, i)).toBeNull()
    })
  })
})

describe('withEasyWeeks replaces a clause, never stacks or strands one', () => {
  const base = 'Very demanding: 15 weeks of training, then race week. This race usually wants 16 weeks of training.'
  it('adds, pluralises, replaces and removes', () => {
    expect(withEasyWeeks(base, 1)).toBe(base.replace('15 weeks', '1 easy week, then 15 weeks'))
    expect(withEasyWeeks(base, 2)).toMatch(/^Very demanding: 2 easy weeks, then 15 weeks/)
    expect(withEasyWeeks(withEasyWeeks(base, 1), 2)).toMatch(/^Very demanding: 2 easy weeks, then 15 weeks/)
    expect(withEasyWeeks(withEasyWeeks(base, 1), 0)).toBe(base)   // a stale clause is removed, not stranded
  })
  it('leaves any other note, and no note, alone', () => {
    expect(withEasyWeeks('Demanding: your inputs cap how far the plan can build.', 1)).toBe('Demanding: your inputs cap how far the plan can build.')
    expect(withEasyWeeks(undefined, 1)).toBeUndefined()
  })
})

describe('the check fires on a wrong number in the new wording', () => {
  it('training weeks, and easy weeks on a composed plan', () => {
    const { i, plan } = revealed(10, MONDAY_BEFORE)
    const note = plan.meta.difficulty_note!
    const set = (n: string) => ({ ...plan, meta: { ...plan.meta, difficulty_note: n } }) as Plan
    expect(pred.test(set(note.replace(/\d+ weeks of training/, '99 weeks of training')), i)).toMatch(/note 99 weeks of training/)
    expect(pred.test(set(note.replace(/\d+ easy week/, '3 easy week')), i)).toMatch(/note 3 easy weeks, plan 1/)
    expect(pred.test(set(note.replace(/\d+ easy weeks?, then /, '')), i)).toMatch(/note 0 easy weeks, plan 1/)
  })
})
