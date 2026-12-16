import { describe, it, expect } from 'vitest'
import { mergePlan, buildUserMessage } from './enrich'
import { FUELLING_PRACTICE_NOTE } from '@/lib/plan/fuellingNotes'
import { generateRulePlan } from '@/lib/plan/ruleEngine'
import { validateStoredPlan, validateSavedPlan } from '@/lib/plan/validateStoredPlan'
import type { Plan, GeneratorInput } from '@/types/plan'

/**
 * ENRICH-LR-SEGMENT-NOTE-01 — the race-pace segment of a long run is PRESCRIPTION, so the enricher may not drop,
 * reword or invent it.
 *
 * 📐 Measured 2026-12-16 across 47 live plans: 25 of 36 §25 long runs had lost "Final N% at …", in 12 plans. The founder's
 * own week 9 read *"24 km at the top end of Zone 2–3 … Trust the easy pace anyway."* under a header saying
 * "Finish at 5:41 /km". Three causes: the model was never shown the segment, the merge had no rule to restore it, and
 * `INV-PLAN-LR-RACE-SEGMENT-PCT` returned [] when the note was absent (its battery case is in verifierBattery.test.ts).
 */
const VOICE = 'Easy first. Hit goal pace on tired legs.'
const SEGMENT = 'Final 40% at MP: 5:41 /km.'

function planWith(notes: string[], extra: Record<string, unknown> = {}): Plan {
  return {
    meta: {} as never,
    weeks: [{
      n: 1, phase: 'peak', type: 'normal', label: 'W1', theme: 't',
      sessions: { sun: { id: 'w1-sun', type: 'easy', label: 'Marathon-pace long run', detail: null, coach_notes: notes, ...extra } },
    }],
  } as unknown as Plan
}
const enrichedWith = (notes: string[]) => ({
  meta: {},
  weeks: [{ n: 1, label: 'W1', theme: 't', sessions: { sun: { coach_notes: notes } } }],
}) as never
const notesOf = (p: Plan) => (p.weeks[0]!.sessions as never as Record<string, { coach_notes?: string[] }>).sun!.coach_notes ?? []

describe('ENRICH-LR-SEGMENT-NOTE-01 — the race-pace segment survives the merge', () => {
  it('🔴 the founder\'s week: segment AND fuelling both restored, never one evicting the other', () => {
    // The live enriched notes, verbatim in shape: three voice lines, none of them the segment or the fuelling note.
    const plan = planWith([VOICE, SEGMENT, FUELLING_PRACTICE_NOTE], { lr_segment_pace: '5:41 /km', catalogue_id: 'mp_long_run' })
    const out = notesOf(mergePlan(plan, enrichedWith([
      '29 km long run at the top of {{session_zone}}.',
      'Pay attention to how your legs respond at the 2-hour mark.',
      'That data is worth more than the pace.',
    ]), 'paid'))
    expect(out).toContain(SEGMENT)
    expect(out).toContain(FUELLING_PRACTICE_NOTE)
    expect(out.length).toBeLessThanOrEqual(3)
    expect(out[0], 'one voice line survives').toBe('29 km long run at the top of {{session_zone}}.')
  })

  it('🔴 a reworded segment number is replaced by the engine\'s', () => {
    const plan = planWith([VOICE, SEGMENT], { lr_segment_pace: '5:41 /km', catalogue_id: 'mp_long_run' })
    const out = notesOf(mergePlan(plan, enrichedWith(['Settle in.', 'Final 40% at MP: 5:30 /km.']), 'paid'))
    expect(out).toContain(SEGMENT)
    expect(out.some(n => n.includes('5:30')), 'the model may not move the pace').toBe(false)
  })

  it('🔴 a segment the engine never placed is removed', () => {
    const plan = planWith(['Keep it honest today.'])
    const out = notesOf(mergePlan(plan, enrichedWith(['Nice and easy.', 'Final 30% at HM: 4:50 /km.']), 'paid'))
    expect(out).toEqual(['Nice and easy.'])
  })

  it('🔴 §24b\'s 5K/10K run keeps both its pace segments', () => {
    const mid = 'Middle 20% (≈3.6 km) at marathon pace: 5:20 /km. Controlled, not a tempo session.'
    const fin = 'Final 30% (≈5.4 km) at HM pace: 5:05 /km. This is the work. Exit feeling like you had more.'
    const easy = 'Easy for the first 50%. Let the aerobic base work.'
    const plan = planWith([easy, mid, fin], { lr_segment_pace: '5:05 /km' })
    const out = notesOf(mergePlan(plan, enrichedWith(['Long one. Patience.']), 'paid'))
    // All three are prescription (the easy share too, code review), so they fill the card.
    expect(out).toEqual([easy, mid, fin])
  })

  it('⚠️ an enriched card that kept the segment verbatim is unchanged in content', () => {
    const plan = planWith([VOICE, SEGMENT], { lr_segment_pace: '5:41 /km', catalogue_id: 'mp_long_run' })
    const out = notesOf(mergePlan(plan, enrichedWith(['Start easy.', SEGMENT]), 'paid'))
    expect(out).toEqual(['Start easy.', SEGMENT])
  })

  it('⚠️ voice that merely starts like a fuelling line is kept where the engine wrote none (code review)', () => {
    const plan = planWith(['Keep it honest today.'])
    const out = notesOf(mergePlan(plan, enrichedWith(['Fuel every 40 minutes if you are out past two hours.']), 'paid'))
    expect(out).toEqual(['Fuel every 40 minutes if you are out past two hours.'])
  })

  it('⚠️ a stride line stays last among the voice when an invented segment is removed', () => {
    const STRIDE = '4×20s strides at 5K effort, full recovery between.'
    const plan = planWith(['Easy.', STRIDE])
    const out = notesOf(mergePlan(plan, enrichedWith(['Relax.', 'Final 10% a touch quicker.', STRIDE]), 'paid'))
    expect(out).toEqual(['Relax.', STRIDE])
  })

  it('⚠️ an invented segment on a session with NO engine notes is not handed back', () => {
    const plan = planWith([])
    const out = notesOf(mergePlan(plan, enrichedWith(['Final 30% at HM: 4:50 /km.']), 'paid'))
    expect(out.some(n => /^Final/.test(n))).toBe(false)
  })

  it('⚠️ never an empty card when every enriched line was an invented segment', () => {
    const plan = planWith(['Keep it honest today.'])
    const out = notesOf(mergePlan(plan, enrichedWith(['Final 30% at HM: 4:50 /km.']), 'paid'))
    expect(out).toEqual(['Keep it honest today.'])
  })
})

const INPUT = {
      age: 44, goal: 'time_target', max_hr: 185, terrain: 'road', race_date: '2027-04-24', race_name: 'Marathon',
      resting_hr: 48, target_time: '4:00:00', training_age: '2-5yr', max_hr_source: 'user_confirmed', days_available: 4,
      race_distance_km: 42.2, current_weekly_km: 35, days_cannot_train: ['monday', 'wednesday', 'saturday'],
      user_declared_level: 'experienced', longest_recent_run_km: 17, preferred_long_run_day: 'sun',
      recent_quality_training: 'regular', hard_session_relationship: 'love',
} as unknown as GeneratorInput

describe('ENRICH-LR-SEGMENT-NOTE-01 — the model is shown the segment', () => {
  it('🔴 a §25 long run reaches the prompt with its segment line', () => {
    const input = INPUT
    const plan = generateRulePlan(input, 'paid', '2026-12-21', undefined, '2026-12-16')
    const seg = plan.weeks.flatMap(w => Object.values(w.sessions ?? {})).find(s => s?.lr_segment_pace && s.catalogue_id)
    expect(seg, 'the corpus must reach a §25 long run or this case proves nothing').toBeTruthy()
    const line = (seg!.coach_notes ?? []).find(n => !!n && /^Final \d+% at /.test(n))!
    expect(buildUserMessage(plan, input, true, 'km')).toContain(`"segment":[${JSON.stringify(line)}]`)
  })
})

describe('ENRICH-LR-SEGMENT-NOTE-01 — strict where the note can be authored, a warning where it cannot', () => {
  // Code review: four planAdjustment reshapes replace a long run's notes and keep its segment stamp. A stored plan in
  // that shape must not have the runner's trim refused (adjust-plan blocks on errors), and a SAVED plan must still fail.
  const stripped = () => {
    const plan = generateRulePlan(INPUT, 'paid', '2026-12-21', undefined, '2026-12-16')
    const w = plan.weeks.find(x => Object.values(x.sessions ?? {}).some(s => s?.lr_segment_pace && s.catalogue_id))!
    const s = Object.values(w.sessions ?? {}).find(x => x?.lr_segment_pace && x.catalogue_id)!
    s.coach_notes = ['Trimmed to 20km. Long runs have been finishing short.'] as typeof s.coach_notes
    return { plan, n: w.n }
  }
  const segFindings = (v: { code: string; severity: string }[]) => v.filter(x => x.code === 'INV-PLAN-LR-RACE-SEGMENT-PCT')

  it('⚠️ a stored plan warns', () => {
    const { plan, n } = stripped()
    const f = segFindings(validateStoredPlan(plan, n))
    expect(f.length).toBeGreaterThan(0)
    expect(f.every(x => x.severity === 'warn')).toBe(true)
  })

  it('🔴 a saved plan errors', () => {
    const { plan } = stripped()
    const f = segFindings(validateSavedPlan(plan, INPUT))
    expect(f.some(x => x.severity === 'error')).toBe(true)
  })
})
