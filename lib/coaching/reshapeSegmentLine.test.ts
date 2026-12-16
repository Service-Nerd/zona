import { describe, it, expect } from 'vitest'
import { checkAdjustmentTriggers } from './planAdjustment'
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
  currentWeekN: 6, totalWeeks: 12, currentWeekSessions: week(sun), linkedKm: 40, offPlanKm: 0, plannedKm: 40,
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

  it('⚠️ a long run with no race-pace finish is untouched', () => {
    const plain = { ...mpLongRun(), lr_segment_pace: undefined, catalogue_id: undefined, coach_notes: ['Easy.'] } as unknown as Session
    const sun = checkAdjustmentTriggers(input(plain))!.sessionsAfter.find(s => s.id === 'w6-sun')!
    expect((sun.coach_notes ?? []).some(n => !!n && /^Final/.test(n))).toBe(false)
  })
})
