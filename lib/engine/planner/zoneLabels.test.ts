// ZONE-TEXT-NO-ZONES-01 — every "Zone 2" shape a plan with no zones carried, including the maintenance block's,
// which no sampled corpus reaches (maintenance is composed from a finished race plan).
import { describe, it, expect } from 'vitest'
import type { Plan, Session } from '@/types/plan'
import { storedPlanHadZones, stripZonesWithoutAMax } from './zoneLabels'
import { generateMaintenanceBlock } from '@/lib/plan/maintenance'

const SHAPES: Array<[string, string]> = [
  ["Zone 2 only. If you can't hold a conversation, slow down.", "Easy only. If you can't hold a conversation, slow down."],
  ["Zone 2 only. If you're questioning whether to slow down, you should.", "Easy only. If you're questioning whether to slow down, you should."],
  ['8.0km easy. Zone 2 throughout. Conversational pace.', '8.0km easy. Easy, conversational throughout.'],
  ['Zone 2 throughout. Conversational for the first 90%.', 'Easy throughout. Conversational for the first 90%.'],
  ['8.7km easy. Zone 2 throughout. No exceptions.', '8.7km easy. Easy, conversational throughout. No exceptions.'],
  ['3.2km easy. Zone 2. Conversational pace.', '3.2km easy. Easy, conversational pace.'],
  ['Start slower than feels right. First 6 km at Zone 2.', 'Start slower than feels right. First 6 km easy, conversational.'],
  ['Zone 2 ceiling: if HR starts climbing, back off to a walk for 30 seconds before resuming.', 'Easy only: if your breathing climbs, back off to a walk for 30 seconds before resuming.'],
  ['6.0km easy with 4×20s strides. Zone 2 bulk, strides feel easy-fast.', '6.0km easy with 4×20s strides. Easy bulk, strides feel easy-fast.'],
]
const planOf = (sessions: Session[], meta: Record<string, unknown> = {}) =>
  ({ meta, weeks: [{ n: 1, sessions: Object.fromEntries(sessions.map((s, i) => [`d${i}`, s])) }] } as unknown as Plan)

describe('a plan with no zones says "easy, conversational", never "Zone 2"', () => {
  it('🔴 every maintenance session the generator writes is covered, read from its output, not typed', () => {
    // Every week of a block, both intents that add strides, so the strides session is reached (code review).
    for (const intent of ['tick_over', 'stay_sharp'] as const) {
      const weeks = generateMaintenanceBlock({
        raceResult: { outcome: 'finished' } as never, lastRaceWeek: { n: 16 } as never, baseWeeklyKm: 40,
        raceDistanceKm: 21.1, daysAvailable: 4, intent,
      } as never)
      const p = { meta: {}, weeks } as unknown as Plan
      stripZonesWithoutAMax(p)
      const left = weeks.flatMap(w => Object.values(w.sessions)).filter(Boolean)
        .map(s => [s!.detail ?? '', ...(s!.coach_notes ?? [])].join(' ')).filter(t => /Zone 2/.test(t))
      expect(left).toEqual([])
      expect(weeks.flatMap(w => Object.values(w.sessions)).some(s => /strides/.test(s?.detail ?? ''))).toBe(true)
    }
  })

  it.each(SHAPES)('%s', (from, to) => {
    const p = planOf([{ type: 'easy', label: 'Easy run — Zone 2', zone: 'Zone 2', detail: from, coach_notes: [from] } as Session])
    stripZonesWithoutAMax(p)
    const s = Object.values(p.weeks[0].sessions)[0]!
    expect(s.detail).toBe(to)
    expect(s.coach_notes).toEqual([to])
    expect(s.label).toBe('Easy run')
    expect(s.zone).toBeUndefined()
  })

  it('🔴 a plan WITH a derivable max keeps its zones and text', () => {
    const p = planOf([{ type: 'easy', label: 'Easy run — Zone 2', zone: 'Zone 2', detail: SHAPES[0][0] } as Session], { hr_derived_max: 185 })
    stripZonesWithoutAMax(p)
    expect(Object.values(p.weeks[0].sessions)[0]!.detail).toBe(SHAPES[0][0])
  })
})

describe('storedPlanHadZones — what counts as evidence a stored plan had zones', () => {
  const easy = (extra: Partial<Session> = {}) => ({ type: 'easy', label: 'Easy run', ...extra }) as Session
  it('a derived max, a stored max, or one HR target is evidence', () => {
    expect(storedPlanHadZones(planOf([easy()], { hr_derived_max: 185 }))).toBe(true)
    expect(storedPlanHadZones(planOf([easy()], { max_hr: 185 }))).toBe(true)
    expect(storedPlanHadZones(planOf([easy(), easy({ hr_target: '120-140 bpm' } as Partial<Session>)]))).toBe(true)
  })
  it('max_hr 0 is the fallback placeholder, not a max', () => {
    expect(storedPlanHadZones(planOf([easy()], { max_hr: 0 }))).toBe(false)
    const p = planOf([easy({ zone: 'Zone 2' } as Partial<Session>)], { max_hr: 0 })
    stripZonesWithoutAMax(p)
    expect(Object.values(p.weeks[0].sessions)[0]!.zone).toBeUndefined()
  })
  it('the strip leaves a plan with a stored max alone', () => {
    const p = planOf([easy({ zone: 'Zone 2' } as Partial<Session>)], { max_hr: 182 })
    stripZonesWithoutAMax(p)
    expect(Object.values(p.weeks[0].sessions)[0]!.zone).toBe('Zone 2')
  })
  it('🔴 a Zone 2 zone or label with no max and no target is the defect, not evidence', () => {
    expect(storedPlanHadZones(planOf([easy({ zone: 'Zone 2', label: 'Easy run — Zone 2' } as Partial<Session>)]))).toBe(false)
    expect(storedPlanHadZones(planOf([easy()]))).toBe(false)
  })
})

describe('a stored plan of the wrong shape does not throw (review round 7)', () => {
  it('null or missing weeks and sessions, and a string coach_notes', () => {
    expect(storedPlanHadZones({ meta: {}, weeks: undefined } as unknown as Plan)).toBe(false)
    expect(() => stripZonesWithoutAMax({ meta: {}, weeks: undefined } as unknown as Plan)).not.toThrow()
    expect(() => stripZonesWithoutAMax({ meta: {}, weeks: [{ n: 1, sessions: null }, null] } as unknown as Plan)).not.toThrow()
    expect(() => stripZonesWithoutAMax(planOf([{ type: 'easy', label: 7, detail: 3, coach_notes: 'Zone 2 only.' } as unknown as Session]))).not.toThrow()
  })
})
