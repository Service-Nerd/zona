import { describe, it, expect } from 'vitest'
import { generateRulePlan } from './ruleEngine'
import { cohortGrid, COHORT_PLAN_START } from './cohortGrid'
import { catalogueRowFor } from './catalogueLink'
import { composeSession } from './sessionComposer'
import { resolveDisplayFigures } from './sessionSteps'
import { sessionSilhouette } from '@/lib/ui/sessionSilhouette'
import { runCardShape } from '@/lib/ui/todayRunCard'
import type { Session } from '@/types/plan'

// LR-SEGMENT-UNDRAWN-01: §24b's 5K/10K peak long run (easy, marathon pace, half-marathon pace) drew as hard throughout.
// Real engine sessions, so a change to how the engine builds the run fails here rather than on a runner's screen.
const runs: Session[] = []
for (const input of cohortGrid().filter(i => (i.race_distance_km ?? 99) <= 10 && i.goal === 'time_target').filter((_, i) => i % 61 === 0)) {
  let plan
  try { plan = generateRulePlan(input, 'trial', COHORT_PLAN_START, undefined, COHORT_PLAN_START) } catch { continue }
  for (const w of plan.weeks) for (const s of Object.values(w.sessions) as (Session | null | undefined)[]) {
    if (s?.role === 'long_run' && s.lr_segment_pace) runs.push(s)
  }
}
const compose = (s: Session) => composeSession({ session: s, catalogueRow: catalogueRowFor(s) })!

describe('§24b long run on the session screen and Today', () => {
  it('the sample has them', () => expect(runs.length).toBeGreaterThan(20))

  it('is drawn easy, then marathon pace, then a faster finish, to its full length', () => {
    for (const s of runs) {
      const drawn = sessionSilhouette(compose(s), null)!
      const main = drawn.filter(x => x.part === 'main')
      expect(main.map(x => x.work)).toEqual([false, true, true])
      expect(main.map(x => x.level)).toEqual([2, 3, 3.5])
      expect(drawn.reduce((a, x) => a + x.mins, 0)).toBe(s.duration_mins)
      expect(runCardShape(s)).toEqual(drawn)
    }
  })

  it('states the same shares and paces as the note on the same card', () => {
    for (const s of runs) {
      const { lead_in_segment: lead, race_pace_segment: finish } = compose(s)
      const notes = (s.coach_notes ?? []).join('\n')
      expect(lead!.pace_target).toMatch(/^\d+:\d{2}/)
      expect(notes).toContain(`Middle ${lead!.duration_pct}% `)
      expect(notes).toContain(`at marathon pace: ${lead!.pace_target}`)
      expect(notes).toContain(`Final ${finish!.duration_pct}% `)
      expect(notes).toContain(`at HM pace: ${finish!.pace_target}`)
    }
  })

  it('its rows add up to the main set, in km, miles and minutes', () => {
    const mins = (t: string) => { const h = t.match(/(\d+)h(?: (\d+))?/); return h ? +h[1] * 60 + +(h[2] ?? 0) : parseInt(t, 10) }
    // A part under one whole km or mile shows minutes on a distance card (UNITS-SUBUNIT-01), so it adds no distance.
    const dist = (t: string) => (t.startsWith('~') ? parseInt(t.slice(1), 10) : 0)
    for (const s of runs) for (const [metric, units, n] of [['distance', 'km', dist], ['distance', 'mi', dist], ['duration', 'km', mins]] as const) {
      const f = resolveDisplayFigures(compose(s), { metric, units, sessionDistanceKm: s.distance_km ?? null })
      expect(n(f.mainEasy) + n(f.leadIn!) + n(f.racePace!), `${s.id} ${metric} ${units}`).toBe(n(f.mainSet))
    }
  })

  it('an eased run keeps a real easy part, and its distances', () => {
    for (const s of runs) {
      const eased = { ...s, duration_mins: Math.round(s.duration_mins! * 0.7), distance_km: Math.round(s.distance_km! * 0.7) }
      const st = compose(eased)
      expect(st.main.duration_mins, s.id).toBeGreaterThan(5)
      expect(st.main.distance_km, s.id).toBeGreaterThan(0)
      expect(sessionSilhouette(st, null)!.reduce((a, x) => a + x.mins, 0)).toBe(eased.duration_mins)
    }
  })

  it('without the note there is no invented marathon pace', () => {
    expect(compose({ ...runs[0], coach_notes: ['Hold back early.'] }).lead_in_segment!.pace_target).toBeNull()
  })

  it('a marathon long run whose catalogue row is missing is not drawn as this one', () => {
    const lost = { ...runs[0], catalogue_id: 'gone' }
    expect(composeSession({ session: lost, catalogueRow: null })!.lead_in_segment).toBeUndefined()
    expect(runCardShape({ ...lost, catalogue_id: 'gone' })).toBeNull()
  })
})
