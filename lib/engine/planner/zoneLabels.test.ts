// ZONE-TEXT-NO-ZONES-01 — every "Zone 2" shape a plan with no zones carried, including the maintenance block's,
// which no sampled corpus reaches (maintenance is composed from a finished race plan).
import { describe, it, expect } from 'vitest'
import type { Plan, Session } from '@/types/plan'
import { stripZonesWithoutAMax } from './zoneLabels'

const SHAPES: Array<[string, string]> = [
  ["Zone 2 only. If you can't hold a conversation, slow down.", "Easy only. If you can't hold a conversation, slow down."],
  ["Zone 2 only. If you're questioning whether to slow down, you should.", "Easy only. If you're questioning whether to slow down, you should."],
  ['8.0km easy. Zone 2 throughout. Conversational pace.', '8.0km easy. Easy, conversational throughout.'],
  ['Zone 2 throughout. Conversational for the first 90%.', 'Easy throughout. Conversational for the first 90%.'],
  ['8.7km easy. Zone 2 throughout. No exceptions.', '8.7km easy. Easy, conversational throughout. No exceptions.'],
  ['3.2km easy. Zone 2. Conversational pace.', '3.2km easy. Easy, conversational pace.'],
  ['Start slower than feels right. First 6 km at Zone 2.', 'Start slower than feels right. First 6 km easy, conversational.'],
  ['Zone 2 ceiling: if HR starts climbing, back off to a walk for 30 seconds before resuming.', 'Easy, conversational ceiling: if HR starts climbing, back off to a walk for 30 seconds before resuming.'],
]
const planOf = (sessions: Session[], meta: Record<string, unknown> = {}) =>
  ({ meta, weeks: [{ n: 1, sessions: Object.fromEntries(sessions.map((s, i) => [`d${i}`, s])) }] } as unknown as Plan)

describe('a plan with no zones says "easy, conversational", never "Zone 2"', () => {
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
