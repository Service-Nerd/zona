// WIZARD-HARD-SESSION-OVERLAP-01 (§79 Am. 6): every claim on a level card is true of the engine. Each arm names the
// sentence it protects and reads the config or catalogue fact behind it, so a change to the engine that makes a
// card false fails here instead of shipping a promise the plan does not keep.
//
// Why: the cards used to say "Got a base. Tempo and threshold in the mix" while intermediate already reached
// intervals and hills, and "The full toolkit" promised a difference that came down to two catalogue rows.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { V1_SESSION_CATALOGUE } from '@/lib/plan/sessionCatalogueData'
import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import { LEVEL_CARD_COPY, HARD_SESSIONS_SUBTITLE } from './levelCardCopy'

const RANK = { beginner: 0, intermediate: 1, experienced: 2 } as const
const reachable = (level: keyof typeof RANK) =>
  V1_SESSION_CATALOGUE.filter(r => RANK[r.fitness_level_min] <= RANK[level]).map(r => r.id)
const Q = GENERATION_CONFIG.QUALITY_SESSIONS_PER_WEEK_MAX

describe('"Building the base." — Mostly easy running. A harder session only if you\'re chasing a time.', () => {
  it('🔴 no harder session for a finish goal, at most one for a time goal (§110 Am. 2)', () => {
    expect(LEVEL_CARD_COPY.beginner.sub).toMatch(/only if you're chasing a time/)
    expect(Q.beginner).toBe(0)
    expect(GENERATION_CONFIG.BEGINNER_TIME_TARGET_QUALITY_PER_WEEK_MAX).toBe(1)
  })
})

describe('"Got a base." — Up to two harder sessions a week: tempo, threshold, intervals, hills.', () => {
  it('🔴 "up to two": the weekly quality cap is 2', () => {
    expect(LEVEL_CARD_COPY.intermediate.sub).toMatch(/^Up to two harder sessions a week/)
    expect(Q.intermediate).toBe(2)
  })

  it('🔴 every family it names is reachable at intermediate', () => {
    const ids = reachable('intermediate')
    for (const [family, re] of [
      ['tempo', /^tempo_/], ['threshold', /^threshold_/], ['intervals', /^intervals_/], ['hills', /hill/],
    ] as const) {
      expect(LEVEL_CARD_COPY.intermediate.sub, family).toContain(family)
      expect(ids.filter(id => re.test(id)), `${family} reachable at intermediate`).not.toEqual([])
    }
  })
})

describe('"The full toolkit." — Everything above, plus the toughest interval sets.', () => {
  it('🔴 "everything above": nothing intermediate reaches is lost, and the cap is not lower', () => {
    expect(reachable('experienced')).toEqual(expect.arrayContaining(reachable('intermediate')))
    expect(Q.experienced).toBeGreaterThanOrEqual(Q.intermediate)
  })

  it('🔴 "plus the toughest interval sets": the rows only experienced reaches exist, and are interval sets', () => {
    const extra = V1_SESSION_CATALOGUE.filter(r => r.fitness_level_min === 'experienced').map(r => r.id)
    expect(extra.length).toBeGreaterThan(0)
    for (const id of extra) expect(id, 'an experienced-only row that is not an interval set makes the card false').toMatch(/^intervals_/)
  })
})

describe('the steps do not re-ask each other (ui-patterns § Wizard step inventory)', () => {
  it('🔴 no level card claims history: that is "Been doing the hard stuff?"', () => {
    for (const { sub } of Object.values(LEVEL_CARD_COPY))
      expect(sub).not.toMatch(/\b(used to|comfortable with|newer to|rebuilding|consistent miles)\b/i)
  })

  it('🔴 the hard-sessions subtitle asks temperament and lists no session types', () => {
    expect(HARD_SESSIONS_SUBTITLE).not.toMatch(/interval|tempo|threshold|hill/i)
  })

  it('🔴 the wizard renders this module, not its own copy', () => {
    const wizard = readFileSync('app/dashboard/GeneratePlanScreen.tsx', 'utf8')
    expect(wizard).toMatch(/const LEVEL_COPY = LEVEL_CARD_COPY/)
    expect(wizard).toMatch(/'hard-sessions':\s*\{ title: 'You and hard sessions\.', subtitle: HARD_SESSIONS_SUBTITLE \}/)
  })
})
