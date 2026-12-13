// §81 Am. 4 (WEEKDAY-OVERRUN-BOUND-01) — the pick, with the real selector and catalogue and a stubbed sizer.
import { describe, it, expect } from 'vitest'
import { pickWithinWeekdayCap, firstWithinWeekdayCap, weekdayOverrunBound, type SelectArgs } from './weekdayCapPick'
import { neuromuscularLabel, ruleLabelCarriesHillStrides } from '@/lib/plan/neuromuscular'
import { V1_SESSION_CATALOGUE, selectCatalogueSession, type SessionCatalogueRow } from '@/lib/plan/sessionCatalogueData'

const base = (over: Partial<SelectArgs> = {}): SelectArgs => ({
  catalogue: V1_SESSION_CATALOGUE, phase: 'build', distanceKey: '10K', fitness: 'experienced', tier: 'paid',
  weekN: 6, slotIndex: 0, preferredCategory: 'threshold', weeklyKm: 40,
  rowUsage: new Map(), rowLast: new Map(), poolSizes: [],
  ...over,
} as SelectArgs)
const CAPPED = { max_weekday_mins: 30 }
const BOUND = weekdayOverrunBound(30)   // 45
const normal = (a: SelectArgs) => selectCatalogueSession({ ...a, rowUsage: new Map(a.rowUsage), rowLast: new Map(a.rowLast), poolSizes: [] })

describe('§81 Am. 4 — re-select within the category where a row fits', () => {
  it('the bound is §81\'s own tolerance on the cap, not a second number', () => {
    expect(BOUND).toBe(45)
  })

  it('an uncapped day, or a weekend, takes the normal pick untouched', () => {
    const a = base()
    const n = normal(a)!
    expect(pickWithinWeekdayCap(base(), 'wed', {}, () => 999)!.id).toBe(n.id)
    expect(pickWithinWeekdayCap(base(), 'sat', CAPPED, () => 999)!.id).toBe(n.id)
  })

  it('a normal pick that fits stands', () => {
    const n = normal(base())!
    expect(pickWithinWeekdayCap(base(), 'wed', CAPPED, () => 40)!.id).toBe(n.id)
  })

  it('a pick past the bound is replaced by a FITTING row of the SAME category', () => {
    const n = normal(base())!
    const mins = (r: SessionCatalogueRow) => r.id === n.id ? 60 : 40
    const got = pickWithinWeekdayCap(base(), 'wed', CAPPED, mins)!
    expect(got.id).not.toBe(n.id)
    expect(got.category).toBe(n.category)
    expect(mins(got)).toBeLessThanOrEqual(BOUND)
  })

  it('🔴 never re-categorised: when no row of its kind fits, the normal pick stands (declared by §81 Am. 2)', () => {
    const n = normal(base())!
    const got = pickWithinWeekdayCap(base(), 'wed', CAPPED, r => r.category === n.category ? 60 : 20)!
    expect(got.id).toBe(n.id)
  })

  it('🔴 a substitute is never last week\'s row, even when it is the only row that fits', () => {
    const n = normal(base())!
    const other = V1_SESSION_CATALOGUE.find(r => r.category === n.category && r.id !== n.id
      && normal(base({ catalogue: [r] }))?.id === r.id)!
    const a = base({ rowLast: new Map([['threshold', other.id]]) })
    const trial = normal(a)!
    const got = pickWithinWeekdayCap(a, 'wed', CAPPED, r => r.id === other.id ? 30 : 60)!
    expect(got.id).not.toBe(other.id)
    expect(got.id).toBe(trial.id)
  })

  it('a fitting pick that repeats last week\'s row is re-picked from the other rows that fit', () => {
    const n = normal(base())!
    // Every other row used once, n never: least-used outranks not-last in the selector, so it repeats n.
    const usage = new Map(V1_SESSION_CATALOGUE.filter(r => r.id !== n.id).map(r => [r.id, 1] as [string, number]))
    const a = base({ rowLast: new Map([['threshold', n.id]]), rowUsage: usage })
    const trial = normal(a)!
    expect(trial.id).toBe(n.id)
    const got = pickWithinWeekdayCap(a, 'wed', CAPPED, () => 40)!
    expect(got.id).not.toBe(n.id)
    expect(got.category).toBe(n.category)
  })

  it('only the real pick is recorded in the rotation state and §53\'s pool sizes', () => {
    const n = normal(base())!
    const a = base()
    pickWithinWeekdayCap(a, 'wed', CAPPED, r => r.id === n.id ? 60 : 40)
    expect(Array.from(a.rowUsage!.values()).reduce((x, y) => x + y, 0)).toBe(1)
    expect(a.poolSizes).toHaveLength(1)
  })

  it('🔴 a substitute records the pool the normal pick saw, not its filtered list (§53\'s cap is built from it)', () => {
    const n = normal(base())!
    const seen: number[] = []
    selectCatalogueSession({ ...base(), poolSizes: seen })
    const a = base()
    const got = pickWithinWeekdayCap(a, 'wed', CAPPED, r => r.id === n.id ? 60 : 40)!
    expect(got.id).not.toBe(n.id)
    expect(a.poolSizes).toEqual(seen)
  })

  it('🔴 a substitute is never the row the other slot already took this week (§93)', () => {
    const n = normal(base())!
    const only = V1_SESSION_CATALOGUE.find(r => r.category === n.category && r.id !== n.id
      && normal(base({ catalogue: [r] }))?.id === r.id)!
    const fits = (r: SessionCatalogueRow) => r.id === only.id ? 30 : 60
    expect(pickWithinWeekdayCap(base(), 'wed', CAPPED, fits)!.id).toBe(only.id)
    expect(pickWithinWeekdayCap(base(), 'wed', CAPPED, fits, undefined, only.id)!.id).toBe(n.id)
  })

  it('a ranked pick (the odd-taper race-specific row) takes the first row that fits, else the first', () => {
    const [a, b, c] = V1_SESSION_CATALOGUE
    expect(firstWithinWeekdayCap([a, b, c], 'wed', CAPPED, r => r.id === a.id ? 60 : 40)!.id).toBe(b.id)
    expect(firstWithinWeekdayCap([a, b, c], 'wed', CAPPED, () => 60)!.id).toBe(a.id)
    expect(firstWithinWeekdayCap([a, b, c], 'sat', CAPPED, r => r.id === a.id ? 60 : 40)!.id).toBe(a.id)
    expect(firstWithinWeekdayCap([], 'wed', CAPPED, () => 40)).toBeUndefined()
  })
})

describe('§135 twin check reads hill strides from the label\'s own owner', () => {
  it('round-trips neuromuscularLabel: hill strides yes, plain strides no', () => {
    const hill = neuromuscularLabel('Easy run — Zone 2', 1, 'beginner', [], false, false)
    const plain = neuromuscularLabel('Easy run — Zone 2', 1, 'beginner', ['knee'], false, false)
    expect(ruleLabelCarriesHillStrides(hill)).toBe(true)
    expect(ruleLabelCarriesHillStrides(plain)).toBe(false)
    expect(ruleLabelCarriesHillStrides(undefined)).toBe(false)
  })
})
