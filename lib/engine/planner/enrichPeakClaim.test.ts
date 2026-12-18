// ENRICH-PEAK-CLAIM-01 — claim 4a for ENRICHED copy. The rule engine judged "highest volume" against the whole plan;
// the enrich prompt and `INV-PLAN-COPY-MATCHES-SESSIONS` judged it against the week before, so the founder's London plan
// shipped "This is the highest volume week" on a 57 km week 12 under a 62 km week 14.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { generateRulePlan } from '@/lib/plan/ruleEngine'
import { cohortGrid, COHORT_PLAN_START } from '@/lib/plan/cohortGrid'
import { gateViolations } from '@/lib/engine/gate'
import { buildUserMessage } from '@/lib/ai/enrich'
import { refreshWeekCopyIfStale } from './weekCopy'
import { copyClaimsIntensity } from '@/lib/plan/copyClaims'
import { applyAdjustmentToPlan } from '@/lib/coaching/adjustmentEngine'
import { isPlanVolumePeak, isOverloadWeek, weekIntensityFlags } from '@/lib/plan/weekIntensityFlags'
import type { GeneratorInput, Plan, Week } from '@/types/plan'

const w = (n: number, type: string, km: number) => ({ n, type, weekly_km: km }) as unknown as Week

describe('isPlanVolumePeak — the flag the prompt and the gate share', () => {
  it('🔴 the founder shape: week 12 overloads week 11 but is not the peak', () => {
    const weeks = [w(11, 'normal', 50), w(12, 'normal', 57), w(13, 'normal', 55), w(14, 'normal', 62), w(15, 'taper', 53)]
    expect(isOverloadWeek(weeks[1], weeks)).toBe(true)
    expect(isPlanVolumePeak(weeks[1], weeks)).toBe(false)
    expect(isPlanVolumePeak(weeks[3], weeks)).toBe(true)
  })
  it('🔴 a maintenance-profile plan is sent no peak to claim, as in rule copy (code review)', () => {
    const weeks = [w(1, 'normal', 30), w(2, 'normal', 31), w(3, 'normal', 32)].map(x => ({ ...x, sessions: {} }))
    expect(weekIntensityFlags(weeks[2], { weeks, volumeProfile: 'maintenance' }).isPlanVolumePeak).toBe(false)
    expect(weekIntensityFlags(weeks[2], { weeks, volumeProfile: 'build' }).isPlanVolumePeak).toBe(true)
  })
  it('a race week or a foundation week does not out-volume the peak', () => {
    const weeks = [w(0, 'normal', 70), w(1, 'normal', 40), w(2, 'normal', 45), w(3, 'race', 80)]
    expect(isPlanVolumePeak(weeks[2], weeks)).toBe(true)
  })
})

const claims = (x: Week) => /highest volume|fitness is built/.test(`${x.label ?? ''} | ${x.theme ?? ''}`.toLowerCase())
const gen = (i: GeneratorInput) => { try { return generateRulePlan(i, 'trial', COHORT_PLAN_START, undefined, COHORT_PLAN_START) as Plan } catch { return null } }
// A marathon whose rule copy claims the peak AND has an earlier overload week to plant a false claim on.
const { input, base, peakIdx, k } = (() => {
  for (const i of (cohortGrid() as GeneratorInput[]).filter((x, j) => x.race_distance_km > 40 && j % 7 === 0)) {
    const p = gen(i); if (!p) continue
    const peakIdx = p.weeks.findIndex(x => x.n >= 1 && claims(x))
    if (peakIdx < 0) continue
    const k = p.weeks.slice(0, peakIdx).findLastIndex(x => x.n >= 1 && x.type !== 'deload' && isOverloadWeek(x, p.weeks)
      && x.weekly_km < p.weeks[peakIdx]!.weekly_km)
    if (k >= 0) return { input: i, base: p, peakIdx, k }
  }
  throw new Error('no marathon plan in the grid carries a peak claim with an earlier overload week')
})()

describe('INV-PLAN-COPY-MATCHES-SESSIONS — the peak arm reads the whole plan', () => {
  const copyHits = (p: Plan) => gateViolations(p, input, 'saved')
    .filter(v => v.code === 'INV-PLAN-COPY-MATCHES-SESSIONS').map(v => v.week)

  it('the rule plan carries a true peak claim, and the gate accepts it', () => {
    expect(peakIdx).toBeGreaterThan(0)
    expect(copyHits(base)).toEqual([])
  })
  it('🔴 the same claim on an earlier, smaller overload week is rejected — enriched copy reaches here', () => {
    const p = structuredClone(base)
    p.weeks[k]!.theme = 'This is the highest volume week. Everything else stays easy.'
    expect(copyHits(p)).toEqual([p.weeks[k]!.n])
  })
  it('🔴 the phrase is the claim, wherever it sits — the prompt forbids it off the peak (review rounds 4–5)', () => {
    for (const theme of ['This is the highest volume week, with the taper ahead.', 'Not a race but the highest volume week',
      'Not only the highest volume week of the block', 'The highest volume week comes in week 14.',
      'Highest volume week, no intervals.']) {
      const p = structuredClone(base); p.weeks[k]!.theme = theme
      expect(copyHits(p), theme).toEqual([p.weeks[k]!.n])
    }
  })
  it('a peak phrase never disarms an intensity claim in the same sentence', () => {
    expect(copyClaimsIntensity(null, 'Tempo Tuesday, not the highest volume week yet')).toBe(true)
  })
  it('🔴 a reshape relabels an inherited false claim, so the stored plan is not refused (code review)', () => {
    // A stored week with the false line, then a reshape that moves its km: the gate's detail carries the km, so the
    // inherited finding would read as NEW and `adjust-plan` would refuse. The reshape's copy refresh must clear it.
    const p = structuredClone(base)
    p.weeks[k]!.theme = 'This is the highest volume week. Everything else stays easy.'
    p.weeks[k]!.weekly_km -= 3
    expect(refreshWeekCopyIfStale(p, p.weeks[k]!.n)).toBe(true)
    expect(claims(p.weeks[k]!)).toBe(false)
    expect(copyHits(p)).toEqual([])
  })
  it('🔴 reshaping the BIGGER week leaves the inherited finding on the claimed week unchanged (code review)', () => {
    // `violationFingerprint` keys on the message; a message carrying the other week's km read as new and was refused.
    const p = structuredClone(base)
    p.weeks[k]!.theme = 'This is the highest volume week. Everything else stays easy.'
    const msg = (q: Plan) => gateViolations(q, input, 'saved')
      .filter(v => v.code === 'INV-PLAN-COPY-MATCHES-SESSIONS' && v.week === q.weeks[k]!.n).map(v => v.message)
    const before = msg(p)
    p.weeks[peakIdx]!.weekly_km -= 1
    expect(before.length).toBe(1)
    expect(msg(p)).toEqual(before)
  })
  it('🔴 a plateau week relabelled is not handed the claim straight back (code review)', () => {
    // Equal to the week before: not an overload, not out-volumed. The stale test and the relabel must agree.
    const p = structuredClone(base)
    const prev = p.weeks.slice(0, peakIdx).reverse().find(x => x.type !== 'deload')!
    prev.weekly_km = p.weeks[peakIdx]!.weekly_km
    expect(refreshWeekCopyIfStale(p, p.weeks[peakIdx]!.n)).toBe(true)
    expect(claims(p.weeks[peakIdx]!)).toBe(false)
  })
  it('🔴 a reshape writes no week\'s km, so it cannot falsify a true claim on another week (review round 5)', () => {
    // The plan-peak arm judges each week against every other. That is safe for reshape only while no reshape moves a
    // week's `weekly_km`; if one ever does, every week's peak copy needs refreshing, not just the reshaped one.
    const days = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
    const wk = base.weeks[k]!
    const after = days.map(d => (wk.sessions as Record<string, any>)[d]
      ? { ...(wk.sessions as Record<string, any>)[d], distance_km: 30, duration_mins: 200 } : undefined)
    const out = applyAdjustmentToPlan(base, wk.n, after as never, 'missed_session', '2027-01-01T00:00:00Z')
    expect(out.weeks.map(x => x.weekly_km)).toEqual(base.weeks.map(x => x.weekly_km))
  })
  it('a true peak claim survives the refresh untouched', () => {
    const p = structuredClone(base)
    const before = `${p.weeks[peakIdx]!.label}|${p.weeks[peakIdx]!.theme}`
    expect(refreshWeekCopyIfStale(p, p.weeks[peakIdx]!.n)).toBe(false)
    expect(`${p.weeks[peakIdx]!.label}|${p.weeks[peakIdx]!.theme}`).toBe(before)
  })
})

describe('the prompt names the flags the message sends', () => {
  it('🔴 every flag the system prompt defines is a key in the week JSON', () => {
    const src = readFileSync(join(process.cwd(), 'lib/ai/enrich.ts'), 'utf8')
    const block = src.slice(src.indexOf('carries FOUR flags'), src.indexOf('Four groups of words'))
    const named = Array.from(block.matchAll(/^\s+"([a-z_]+)"\s+—/gm), m => m[1])
    expect(named).toEqual(['has_quality', 'has_benchmark', 'is_overload_week', 'is_peak_volume_week'])
    const plan = { meta: { race_name: 'R', race_date: '2027-04-24', race_distance_km: 42.195 },
      weeks: [w(1, 'normal', 50), w(2, 'normal', 57), w(3, 'normal', 62)].map(x => ({ ...x, phase: 'build', sessions: {} })) } as unknown as Plan
    const msg = buildUserMessage(plan, input, true, 'km')
    for (const k of named) expect(msg, k).toContain(`"${k}"`)
    expect(msg).toContain('"is_peak_volume_week":false')
  })
})
