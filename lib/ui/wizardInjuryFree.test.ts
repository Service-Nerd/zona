import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getStepSequence } from '@/app/dashboard/GeneratePlanScreen'
import { flareUpKeyFor, keptRecency } from '@/lib/plan/longRunTimeCap'
import { WIZARD_INJURIES } from '@/lib/plan/wizardOptions'

// WIZARD-INJURY-FREE-01 (SLT 2026-10-28, restoring SLT 2026-09-11): injury adaptation is never paid.
// The engine adapted on every plan, but the wizard asked only paid runners and sent the answer only
// for them, so a free runner's plan heard nothing about their injuries.

const WIZ = readFileSync(join(__dirname, '..', '..', 'app', 'dashboard', 'GeneratePlanScreen.tsx'), 'utf8')

const SEQUENCES = (['finish', 'time_target'] as const).flatMap(goal => [false, true].map(strength => getStepSequence(goal, strength)))

describe('WIZARD-INJURY-FREE-01 and WIZARD-PAID-INPUTS-TIER-01 — one set of questions for every runner', () => {
  it('every sequence asks hard sessions, terrain and injuries, in that order, and injuries is last', () => {
    for (const seq of SEQUENCES) expect(seq.slice(-3)).toEqual(['hard-sessions', 'terrain', 'injuries'])
  })

  it('🔴 the sequence cannot depend on tier: the owner takes no access argument and its body never reads one', () => {
    const at = WIZ.indexOf('export function getStepSequence(')
    const body = WIZ.slice(at, WIZ.indexOf('\n}\n', at))
    expect(at).toBeGreaterThan(-1)
    expect(body.replace(/\/\/.*$/gm, '')).not.toMatch(/paid|tier\b/i)
  })

  it('each answer is sent for every tier: no payload line reads paid access', () => {
    for (const field of ['injury_history', 'injury_recency', 'hard_session_relationship', 'terrain']) {
      const line = WIZ.split('\n').find(l => new RegExp(`^\\s*${field}:`).test(l))
      expect(line, field).toBeDefined()
      expect(line!, field).not.toMatch(/\bhasPaidAccess\b/)
    }
  })

  it('no upsell card sits inside a question', () => {
    expect(WIZ).not.toMatch(/TeaserCard|Unlock /)
  })
})

// INJURY-RECENCY-01 (Design Board 2026-11-20): asked only where the answer changes the plan, and the engine's own limit decides.
describe('INJURY-RECENCY-01 — when the follow-up is asked', () => {
  const asked = (km: number, goal: 'finish' | 'time_target' = 'finish') =>
    WIZARD_INJURIES.filter(i => flareUpKeyFor(i, { race_distance_km: km, goal }))

  it('chip by distance by goal: back from the marathon, plantar fasciitis from the half, no other injury ever', () => {
    for (const goal of ['finish', 'time_target'] as const) {
      for (const km of [5, 10]) expect(asked(km, goal), `${km}`).toEqual([])
      expect(asked(21.1, goal)).toEqual(['Plantar fasciitis'])
      for (const km of [42.2, 50, 100]) expect(asked(km, goal), `${km}`).toEqual(['Back', 'Plantar fasciitis'])
    }
  })

  it('an answer survives only while its injury is ticked and its question is shown', () => {
    const both = { back: 'over_a_year', plantar_fasciitis: 'within_year' } as const
    const marathon = { race_distance_km: 42.2, goal: 'finish' } as const
    expect(keptRecency(['Back', 'Plantar fasciitis'], both, marathon)).toEqual(both)
    expect(keptRecency(['Back'], both, marathon)).toEqual({ back: 'over_a_year' })
    expect(keptRecency(['Back'], both, { race_distance_km: 21.1, goal: 'finish' })).toBeUndefined()
    expect(keptRecency(['Back'], {}, marathon)).toBeUndefined()
  })

  it('the wizard holds no injury or distance list of its own, and the question names its injury', () => {
    expect(WIZ).toContain('const key = flareUpKeyFor(inj, { race_distance_km: distanceKm,')
    expect(WIZ).toContain('`${injury}: when did it last flare up?`')
  })
})
