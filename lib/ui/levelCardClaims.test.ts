// WIZARD-HARD-SESSION-OVERLAP-01 (§79 Am. 6): every claim on a level card is true of the engine, for the distance the
// runner already picked. Each arm names the sentence it protects and reads the fact behind it through the engine's own
// filter (`rowFitsLevel` + `distance_eligibility`), so a catalogue or config change that makes a card false fails here
// instead of shipping a promise the plan does not keep.
//
// Why: the first cut of these words promised intervals and hills to every distance, and a half, marathon or ultra plan
// never contains either; and "the toughest interval sets" existed only for a 10K at 35 km a week. Code review found
// both, with a claims test that stayed green, because it wrote its own level filter and ignored distance.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { V1_SESSION_CATALOGUE, rowFitsLevel, type SessionCatalogueRow } from '@/lib/plan/sessionCatalogueData'
import { GENERATION_CONFIG, type RaceDistanceKey } from '@/lib/plan/generationConfig'
import { generateRulePlan } from '@/lib/plan/ruleEngine'
import type { GeneratorInput, Plan } from '@/types/plan'
import { isHardEffort } from '@/lib/plan/sessionRole'
import { levelCardCopy, INTERMEDIATE_FAMILIES, HARD_SESSIONS_SUBTITLE, HARD_SESSION_COPY } from './levelCardCopy'

const KM: Record<RaceDistanceKey, number> = { '5K': 5, '10K': 10, HM: 21.1, MARATHON: 42.2, '50K': 50, '100K': 100 }
const DISTANCES = Object.keys(KM) as RaceDistanceKey[]
const Q = GENERATION_CONFIG.QUALITY_SESSIONS_PER_WEEK_MAX

// What each named family means, as catalogue rows. A family is TRUE for a distance when at least one of its rows is
// reachable there at intermediate WITH NO VOLUME FLOOR, so the line holds at any weekly volume.
const FAMILY: Record<string, (r: SessionCatalogueRow) => boolean> = {
  tempo:        r => /^(tempo_|progressive_tempo$)/.test(r.id),
  threshold:    r => r.category === 'threshold',
  intervals:    r => r.category === 'vo2max' && r.id.startsWith('intervals_'),
  hills:        r => r.id === 'hill_reps',
  'hill hikes': r => r.id === 'vert_hike_repeats',
  'race pace':  r => r.category === 'race_specific',
}
// UTC throughout: a local-midnight date formatted with toISOString() is a different day in London and in CI.
const race = (wk: number) => { const d = new Date(Date.UTC(2026, 3, 26)); d.setUTCDate(d.getUTCDate() + wk * 7); return d.toISOString().slice(0, 10) }
// Road distances: a time goal a real runner at this volume would set. Ultras: a finish goal, the product's usual one.
const goalFor = (km: number): Partial<GeneratorInput> => km > 43 ? { goal: 'finish' }
  : { goal: 'time_target', target_time: km <= 5 ? '0:22:00' : km <= 10 ? '0:46:00' : km < 30 ? '1:42:00' : '3:35:00' }
const genAt = (km: number, o: Partial<GeneratorInput>): Plan => generateRulePlan({
  race_date: race(24), race_distance_km: km, ...goalFor(km),
  current_weekly_km: 30, longest_recent_run_km: 10, days_available: 4, age: 40, training_age: '5yr+',
  recent_quality_training: 'regular', hard_session_relationship: 'neutral',
  resting_hr: 50, max_hr: 186, preferred_long_run_day: 'sun', ...o,
} as GeneratorInput, 'paid', '2026-04-27')
// A runner reads a maximal time trial as a harder session, so count hard EFFORTS (sessionRole: "the copy").
const qualityIn = (w: Plan['weeks'][number]) => Object.values(w.sessions ?? {}).filter(s => s && isHardEffort(s)).length
const busiest = (p: Plan) => Math.max(...p.weeks.map(qualityIn))
const totalQuality = (p: Plan) => p.weeks.reduce((a, w) => a + qualityIn(w), 0)
const firstQualityWeek = (p: Plan) => p.weeks.find(w => qualityIn(w) > 0)?.n ?? 0
const reach = (d: RaceDistanceKey, level: 'intermediate' | 'experienced', anyVolume = false) =>
  V1_SESSION_CATALOGUE.filter(r => r.distance_eligibility.includes(d) && rowFitsLevel(r, level)
    && (anyVolume || r.min_weekly_km == null))

describe('"Building the base." — Mostly easy running. A harder session only if you\'re chasing a time.', () => {
  it('🔴 no harder session for a finish goal, at most one for a time goal (§110 Am. 2)', () => {
    expect(levelCardCopy(10).beginner.sub).toMatch(/only if you're chasing a time/)
    expect(Q.beginner).toBe(0)
    expect(GENERATION_CONFIG.BEGINNER_TIME_TARGET_QUALITY_PER_WEEK_MAX).toBe(1)
  })
})

describe('"Got a base." — One harder session a week: <the families this distance reaches>.', () => {
  // 🔴 READ FROM THE PLAN, NEVER THE CONFIG. This arm used to assert `QUALITY_SESSIONS_PER_WEEK_MAX.intermediate === 2`
  // and the card said "Up to two" for a day: the second session needs STRUCTURAL experienced (§79 keys the count off
  // structure, and a declaration binds only downward), peak phase and 5+ days, so an intermediate plan never has two.
  beforeAll(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-04-20T09:00:00Z')) })
  afterAll(() => { vi.useRealTimers() })
  it('🔴 "one a week": a declared-intermediate plan never has two, even at 70 km on 6 days', () => {
    for (const d of DISTANCES) {
      expect(levelCardCopy(KM[d]).intermediate.sub).toMatch(/^One harder session a week: /)
      const p = genAt(KM[d], { user_declared_level: 'intermediate', current_weekly_km: 70, longest_recent_run_km: 24, days_available: 6 })
      expect(busiest(p), `${d} intermediate`).toBe(1)
      // The RATE, not only the ceiling: once hard work starts, every build and peak week carries exactly one.
      const working = p.weeks.filter(w => (w.phase === 'build' || w.phase === 'peak') && w.badge !== 'deload')
      expect(working.length, `${d}: no build or peak weeks, so this proves nothing`).toBeGreaterThan(0)
      for (const w of working) expect(qualityIn(w), `${d} week ${w.n} (${w.phase})`).toBe(1)
    }
  })

  for (const d of DISTANCES) {
    it(`🔴 ${d}: every family the line names is reachable at intermediate, at any volume`, () => {
      const sub = levelCardCopy(KM[d]).intermediate.sub
      const rows = reach(d, 'intermediate')
      for (const f of INTERMEDIATE_FAMILIES[d].split(', ')) {
        expect(FAMILY[f], `"${f}" has no definition in this test`).toBeDefined()
        expect(sub, d).toContain(f)
        expect(rows.filter(FAMILY[f]).map(r => r.id), `${d} names "${f}" but no row reaches it`).not.toEqual([])
      }
    })
  }

  it('🔴 the families the founder approved for 5K and 10K are unchanged', () => {
    expect(levelCardCopy(5).intermediate.sub).toBe('One harder session a week: tempo, threshold, intervals, hills.')
    expect(levelCardCopy(10).intermediate.sub).toBe(levelCardCopy(5).intermediate.sub)
  })
})

describe('"The full toolkit." — Everything above, and hard sessions can start sooner if you\'ve been doing them.', () => {
  it('🔴 "everything above": at every distance and volume nothing intermediate reaches is lost, and the cap is not lower', () => {
    for (const d of DISTANCES)
      expect(reach(d, 'experienced', true).map(r => r.id), d)
        .toEqual(expect.arrayContaining(reach(d, 'intermediate', true).map(r => r.id)))
    expect(Q.experienced).toBeGreaterThanOrEqual(Q.intermediate)
  })

  // "can start sooner if you've been doing them": the same runner declared experienced starts quality earlier than
  // declared intermediate, and only when recent hard sessions were regular (§89).
  describe('🔴 "start sooner if you\'ve been doing them" (§89)', () => {
    const runner = (o: Partial<GeneratorInput>): GeneratorInput => ({
      race_date: race(12), race_distance_km: 10, goal: 'time_target', target_time: '0:45:00',
      current_weekly_km: 30, longest_recent_run_km: 10, days_available: 4, age: 40, training_age: '5yr+',
      resting_hr: 50, max_hr: 186, preferred_long_run_day: 'sun', ...o,
    } as GeneratorInput)
    const firstQuality = (p: Plan) => p.weeks.find(w => Object.values(w.sessions).some(s => s?.type === 'quality'))?.n ?? 0
    const gen = (o: Partial<GeneratorInput>) => generateRulePlan(runner(o), 'paid', '2026-04-27')
    beforeAll(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-04-20T09:00:00Z')) })
    afterAll(() => { vi.useRealTimers() })

    it('sooner for experienced than for intermediate, when regular', () => {
      const exp = gen({ user_declared_level: 'experienced', recent_quality_training: 'regular' })
      const int = gen({ user_declared_level: 'intermediate', recent_quality_training: 'regular' })
      expect(exp.meta.early_quality_onset).toBe(true)
      expect(firstQuality(exp)).toBeGreaterThan(0)
      expect(firstQuality(exp)).toBeLessThan(firstQuality(int))
    })

    it('not sooner when the runner has not been doing them', () => {
      const exp = gen({ user_declared_level: 'experienced', recent_quality_training: 'occasional' })
      expect(exp.meta.early_quality_onset).not.toBe(true)
    })
  })
})

describe('"You and hard sessions." — each card says what the plan does with the answer', () => {
  // The runner the brake has something to brake: structural experienced, peak, 6 days, so "Fine either way" reaches two.
  const STRONG = { user_declared_level: 'experienced', current_weekly_km: 70, longest_recent_run_km: 24, days_available: 6 } as const
  beforeAll(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-04-20T09:00:00Z')) })
  afterAll(() => { vi.useRealTimers() })

  it('🔴 "Avoid them … One harder session a week at most": two for "fine either way", one for "avoid" (§110)', () => {
    expect(HARD_SESSION_COPY.avoid.sub).toMatch(/One harder session a week at most/)
    expect(busiest(genAt(10, { ...STRONG, hard_session_relationship: 'neutral' })), 'the twin must reach two, or this arm proves nothing').toBe(2)
    expect(busiest(genAt(10, { ...STRONG, hard_session_relationship: 'avoid' }))).toBe(1)
  })

  it('🔴 "… and not straight away": no "avoid" plan has a hard session in week 1', () => {
    expect(HARD_SESSION_COPY.avoid.sub).toMatch(/not straight away/)
    for (const d of DISTANCES) {
      const p = genAt(KM[d], { ...STRONG, hard_session_relationship: 'avoid' })
      expect(firstQualityWeek(p), `${d}: no hard session at all`).toBeGreaterThan(0)
      expect(firstQualityWeek(p), d).toBeGreaterThan(1)
      expect(busiest(p), `${d}: one a week at most`).toBeLessThanOrEqual(1)
    }
  })

  it('🔴 the plan\'s own note says what the card says, not "later than usual" (true for 39 of 300)', () => {
    const p = genAt(10, { ...STRONG, hard_session_relationship: 'avoid' })
    expect(p.meta.hard_pref_note).toMatch(/one a week at most, and not straight away/)
    expect(p.meta.hard_pref_note).not.toMatch(/later than usual/)
  })

  it('🔴 the "avoid" card no longer promises fewer intervals: 5K/10K plans keep them (§110: substance stays)', () => {
    expect(HARD_SESSION_COPY.avoid.sub).not.toMatch(/interval/i)
  })

  it('🔴 "Bring it on … The plan still builds up to it": "love" adds no hard session over "fine either way"', () => {
    expect(HARD_SESSION_COPY.love.sub).not.toMatch(/more quality|more structure/i)
    for (const d of ['5K', '10K', 'MARATHON'] as const) {
      const love = genAt(KM[d], { ...STRONG, hard_session_relationship: 'love' })
      const neutral = genAt(KM[d], { ...STRONG, hard_session_relationship: 'neutral' })
      expect(totalQuality(neutral), `${d}: the twin has no hard sessions, so this proves nothing`).toBeGreaterThan(0)
      expect(totalQuality(love), d).toBeLessThanOrEqual(totalQuality(neutral))
      expect(firstQualityWeek(love), `${d}: love never starts sooner`).toBeGreaterThanOrEqual(firstQualityWeek(neutral))
    }
  })
})

describe('the steps do not re-ask each other (ui-patterns § Wizard step inventory)', () => {
  it('🔴 no level card claims history: that is "Been doing the hard stuff?"', () => {
    for (const km of [null, ...Object.values(KM)])
      for (const { sub } of Object.values(levelCardCopy(km)))
        expect(sub).not.toMatch(/\b(used to|comfortable with|newer to|rebuilding|consistent miles)\b/i)
  })

  it('🔴 the hard-sessions subtitle asks temperament and lists no session types', () => {
    expect(HARD_SESSIONS_SUBTITLE).not.toMatch(/interval|tempo|threshold|hill/i)
  })

  it('🔴 the wizard renders this module for the chosen distance (code lines, not comments)', () => {
    const wizard = readFileSync('app/dashboard/GeneratePlanScreen.tsx', 'utf8')
    // Anchored at line start, so a commented-out line (`// …`) does not satisfy it.
    expect(wizard).toMatch(/^\s*WIZARD_LEVELS\.map\(value => \(\{ value, \.\.\.levelCardCopy\(distanceKm\)\[value\] \}\)\)/m)
    expect(wizard).toMatch(/^\s*'hard-sessions':\s*\{ title: 'You and hard sessions\.', subtitle: HARD_SESSIONS_SUBTITLE \}/m)
    expect(wizard).not.toMatch(/^\s*const LEVEL_COPY\b/m)
  })
})
