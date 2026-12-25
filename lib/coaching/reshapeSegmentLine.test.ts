import { describe, it, expect } from 'vitest'
import { changesSessions, checkAdjustmentTriggers } from './planAdjustment'
import { composeSession } from '@/lib/plan/sessionComposer'
import type { Session } from '@/types/plan'

/**
 * ENRICH-LR-SEGMENT-NOTE-01 (code review, fix round) — a reshape that keeps a long run's race-pace finish stamped keeps
 * the "Final N% at" line too. The §66 shortfall trim replaced the notes with "Trimmed to …" and kept `lr_segment_pace`
 * through `...s`, so the header said "Finish at 5:41 /km" and the note no longer said how much of the run.
 * Whether a trim SHOULD keep the finish is RESHAPE-LR-SEGMENT-NOTE-01 (Coaching Board); this only keeps the two agreeing.
 */
const SEGMENT = 'Final 40% at MP: 5:41 /km.'
const rest = (d: string): Session => ({ id: `w6-${d}`, type: 'rest', label: 'Rest', detail: null } as Session)
const mpLongRun = (): Session => ({
  id: 'w6-sun', type: 'long', label: 'Marathon-pace long run', detail: null, distance_km: 20,
  catalogue_id: 'mp_long_run', lr_segment_pace: '5:41 /km',
  coach_notes: ['Easy first. Hit goal pace on tired legs.', SEGMENT],
} as unknown as Session)
const week = (sun: Session): Session[] => [...['mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map(rest), sun]
const input = (sun: Session) => ({
  currentWeekN: 6, totalWeeks: 12, currentWeekSessions: week(sun), plan: null, linkedKm: 40, offPlanKm: 0, plannedKm: 40,
  priorWeeksKm: [40, 40, 40, 40], hrInZoneData: [], efTrendPct: null, adjustmentsThisWeek: 0, currentPhase: 'build' as const,
  recentLongRunAnalyses: [{ actualKm: 14, plannedKm: 20, weekN: 5 }, { actualKm: 13, plannedKm: 18, weekN: 4 }],
})

describe('ENRICH-LR-SEGMENT-NOTE-01 — a reshape keeps the race-pace line it keeps stamped', () => {
  it('🔴 the §66 shortfall trim keeps "Final 40% at MP" beside its own note', () => {
    const r = checkAdjustmentTriggers(input(mpLongRun()))
    expect(r?.trigger.type).toBe('long_run_shortfall')
    const sun = r!.sessionsAfter.find(s => s.id === 'w6-sun')!
    expect(sun.lr_segment_pace, 'the stamp survives the trim, which is why the note must').toBe('5:41 /km')
    expect(sun.coach_notes).toContain(SEGMENT)
    expect(sun.coach_notes?.[0]).toMatch(/^Trimmed to /)
  })

  const tenK = () => ({ ...mpLongRun(), type: 'easy', role: 'long_run', catalogue_id: undefined, distance_km: 15, duration_mins: 98, lr_segment_pace: '5:49–6:11 /km',
      coach_notes: ['Easy for the first 50%. Let the aerobic base work.', 'Middle 20% (≈3 km) at marathon pace: 6:04–6:26 /km. Controlled, not a tempo session.',
        'Final 30% (≈4.5 km) at HM pace: 5:49–6:11 /km. This is the work.'] } as unknown as Session)
  const paces = { mid: 'Middle 20% at marathon pace: 6:04–6:26 /km. Controlled, not a tempo session.', fin: 'Final 30% at HM pace: 5:49–6:11 /km. This is the work.' }
  const midPace = (s: Session) => composeSession({ session: s })!.lead_in_segment!.pace_target

  it('🔴 a trimmed 5K/10K long run keeps both paces, so its marathon-pace row still has a number', () => {
    const sun = checkAdjustmentTriggers(input(tenK()))!.sessionsAfter.find(s => s.id === 'w6-sun')!
    expect(sun.coach_notes).toEqual([expect.stringMatching(/^Trimmed to /), paces.mid, paces.fin])
    expect(midPace(sun)).toBe('6:04–6:26 /km')
  })

  it('🔴 a skipped one moved to a make-up day keeps both lines, kilometres included: it is the same length', () => {
    const run = { ...tenK(), id: 'w6-fri' } as Session
    const days = [...['mon', 'tue', 'wed', 'thu'].map(rest), run, rest('sat'), rest('sun')]
    const r = checkAdjustmentTriggers({ ...input(rest('sun')), currentWeekSessions: days, recentLongRunAnalyses: [],
      skipSignal: { reason: 'Life got busy', sessionType: 'long', sessionDay: 'fri', weekSessionsByDay: Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d, i) => [d, days[i]])) },
    } as unknown as Parameters<typeof checkAdjustmentTriggers>[0])!
    expect(r.trigger.type).toBe('skip_with_reason')
    const moved = r.sessionsAfter[5]
    expect(moved.coach_notes).toEqual([expect.stringMatching(/^Make-up session/), run.coach_notes![1], run.coach_notes![2]])
    expect(midPace(moved)).toBe('6:04–6:26 /km')
  })

  it('🔴 a trigger that only observes changes nothing, on a week holding an older make-up with no pace lines', () => {
    const { id: _id, ...copy } = tenK() as Session & { id?: string }
    const older = { ...copy, coach_notes: ['Make-up session. Same effort as the original, no extra load.'] } as Session
    const days = [...['mon', 'tue', 'wed', 'thu'].map(rest), { ...tenK(), id: 'w6-fri' } as Session, older, rest('sun')]
    const r = checkAdjustmentTriggers({ ...input(rest('sun')), currentWeekSessions: days, recentLongRunAnalyses: [], offPlanKm: 30 })!
    expect(r.trigger.type).toBe('shadow_load')
    expect(changesSessions(r)).toBe(false)
  })

  it('🔴 a load trim that keeps the notes drops the old kilometres from them', () => {
    const r = checkAdjustmentTriggers({ ...input(tenK()), linkedKm: 75, recentLongRunAnalyses: [] })!
    expect(r.trigger.type).toBe('acute_chronic_high')
    const sun = r.sessionsAfter[6]
    expect(sun.distance_km).toBeLessThan(15)
    expect(sun.coach_notes).toEqual(expect.arrayContaining([paces.mid, paces.fin]))
  })

  it('⚠️ a long run with no race-pace finish is untouched', () => {
    const plain = { ...mpLongRun(), lr_segment_pace: undefined, catalogue_id: undefined, coach_notes: ['Easy.'] } as unknown as Session
    const sun = checkAdjustmentTriggers(input(plain))!.sessionsAfter.find(s => s.id === 'w6-sun')!
    expect((sun.coach_notes ?? []).some(n => !!n && /^Final/.test(n))).toBe(false)
  })
})
