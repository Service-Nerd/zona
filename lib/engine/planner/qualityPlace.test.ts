// ADR-027 B4u — the PROPERTIES of `placeQuality`, which equivalence and parity cannot state.
//
// 🔑 WHAT ALREADY STANDS BEHIND THE MOVE, so these arms do not repeat it: the body is
// byte-identical to `e09307fe` bar one declared line, `verify:parity` is IDENTICAL over 6,210,
// and a throwaway probe over 8,640 cases — 6,480 of them carrying `day_budgets`, which parity's
// grid never sets — is identical too. All three say the output DID NOT CHANGE. None says the
// result has any property at all, and before this file nothing asserted one at this level:
// §6/§8/§18's spacing, §8/CD-20's second-session floor and Stage B's day choice were each
// checked only through a whole generated plan, if at all.
//
// 📐 THE STAGE B BRANCH IS REACHED, MEASURED, NOT ASSUMED. Instrumented on that probe: the
// day-budget gate was entered 36,288 times and the swap fired 24,192. `varying an axis is not
// reaching the interaction` — so the axis was varied AND the branch counted.
//
// 📐 FALSIFIED, FIVE MUTATIONS, EACH FIRING ON ITS OWN ARM AND ONLY THAT ARM:
//   - `minDaysBetweenQualLong` → 0: spacing arm red.
//   - `weekCanCarrySecondQuality` → `true`: second-session arm red.
//   - `blocked` → an empty set in the day search: blocked-day arm red.
//   - `includeQuality` dropped from the guard: no-quality arm red.
//   - the Stage B swap disabled: Stage B arm red.
//
// ⚠️ A SIXTH MUTATION STAYED GREEN AND IT IS THE CHECK THAT WAS WRONG, NOT THE ARM - THE
// CONDITION IS UNREACHABLE. Removing `!used.includes(d)` from Stage B's eligibility filter
// changed nothing, and the reason is structural rather than a gap in the fixtures: when this
// seam runs, `used` holds EXACTLY ONE day, the long run's (`longRunPlace.ts` has a single
// `used.push`, and `buildWeekSessions` places nothing before it). `dayGap(longDay, longDay)`
// is 0, so the spacing filter on the same line already excludes it. The test cannot distinguish
// a redundant condition from a load-bearing one, so this is recorded rather than asserted:
// `!used.includes(d)` is belt-and-braces today, and it becomes load-bearing the moment anything
// is placed before quality. ⚠️ `MIN_TRAINING_DAYS_FOR_SECOND_QUALITY` → 2 was tried first and
// is NOT a valid falsification either: the arm reads the same constant the module does, so the
// mutation moves both sides and only the vacuity guard fires. That is `a checker sharing the
// producer's assumption`, caught here by trying it.
import { describe, it, expect } from 'vitest'
import { placeQuality, type PlaceQualityArgs } from './qualityPlace'
import { makeQualitySession } from '@/lib/engine/planner/qualitySession'
import { GENERATION_CONFIG, raceDistanceKey } from '@/lib/plan/generationConfig'
import { V1_SESSION_CATALOGUE } from '@/lib/plan/sessionCatalogueData'
import { sessionFloorsFor } from '@/lib/plan/sessionFloors'
import { buildPaceFromVDOT } from '@/lib/plan/paceBands'
import { computeZones } from '@/lib/plan/zones'
// ⚠️ `Day` COMES FROM `days.ts`, NOT `@/types/plan`, AND THE FIRST CUT IMPORTED IT FROM THE
// LATTER. `vitest` ran all six arms GREEN because a type-only import erases to nothing; `tsc`
// rejected the file. `weekDistances.test.ts` records the same trap in its own words - a green
// vitest run on a file tsc rejects is not a green run - and `check:unused` REFUSED the census
// rather than reporting one for a tree that does not compile, which is the arm working.
import { dayGap, type Day } from '@/lib/plan/days'
import type { GeneratorInput, Phase, Session } from '@/types/plan'

const PHASES = [
  { name: 'base', start_week: 1, end_week: 4 },
  { name: 'build', start_week: 5, end_week: 10 },
  { name: 'peak', start_week: 11, end_week: 14 },
  { name: 'taper', start_week: 15, end_week: 16 },
] as unknown as Phase[]

const MIN_GAP = Math.ceil(GENERATION_CONFIG.MIN_HOURS_BETWEEN_QUALITY_AND_LONG / 24)

type Opt = {
  weekN?: number; phase?: 'base' | 'build' | 'peak' | 'taper'
  days?: number; quality?: number; longDay?: Day
  budgets?: Partial<Record<'mon' | 'tue' | 'wed' | 'thu' | 'fri', number>> | null
  injury?: string[]; goal?: 'finish' | 'time_target'; blocked?: Day[]
  raceKm?: number; weeklyKm?: number
}

/** One week, built through the real producers so no fixture invents a value the product never sends. */
function run(o: Opt = {}): { sessions: Partial<Record<Day, Session>>; used: Day[]; longDay: Day } {
  const raceKm = o.raceKm ?? 21.0975
  const weeklyKm = o.weeklyKm ?? 45
  const longDay: Day = o.longDay ?? 'sun'
  const input = {
    goal: o.goal ?? 'finish', age: 40, resting_hr: 55, max_hr: 180,
    preferred_long_run_day: longDay,
    race_date: '2026-06-28', race_distance_km: raceKm, current_weekly_km: weeklyKm,
    longest_recent_run_km: Math.max(5, Math.round(weeklyKm / 3)),
    days_available: o.days ?? 5,
    user_declared_level: 'intermediate',
    injury_history: o.injury ?? [],
    ...(o.budgets ? { day_budgets: o.budgets, max_weekday_mins: 60 } : {}),
    ...(o.goal === 'time_target' ? { goal_time_mins: Math.round(raceKm * 6) } : {}),
  } as unknown as GeneratorInput

  const sessions: Partial<Record<Day, Session>> = {}
  // The long run is already placed when this seam runs, exactly as in `buildWeekSessions`.
  const used: Day[] = [longDay]
  sessions[longDay] = { id: `w1-${longDay}`, type: 'easy', label: 'Long run', detail: null,
    distance_km: 16, duration_mins: 100, primary_metric: 'distance' } as unknown as Session

  const pace = buildPaceFromVDOT(40, 42)
  const args: PlaceQualityArgs = {
    sessions, used,
    weekN: o.weekN ?? 7,
    phase: (o.phase ?? 'build') as PlaceQualityArgs['phase'],
    phases: PHASES,
    isDeload: false,
    weeklyKm, totalWeeks: 16,
    input,
    zones: computeZones(180, 55),
    pace,
    metric: 'distance',
    tier: 'paid',
    catalogue: V1_SESSION_CATALOGUE as PlaceQualityArgs['catalogue'],
    distKey: raceDistanceKey(raceKm),
    goalPace: o.goal === 'time_target' ? '5:00 /km' : null,
    goalPaceMins: o.goal === 'time_target' ? 5 : null,
    intensityFitness: 'intermediate',
    blocked: new Set<Day>(o.blocked ?? []),
    daysAvailable: o.days ?? 5,
    includeQuality: (o.quality ?? 1) > 0,
    qualityCountInPeak: o.quality ?? 1,
    qualKmPrimary: 10, qualKmPerSession: 10,
    peakWeeksTotal: 4,
    minDist: sessionFloorsFor(input.longest_recent_run_km),
    longDay,
    buildRotationIndex: 0, peakRotationIndex: 0,
    vo2BuildSlotIndex: 0, vo2MustOpenBuild: false,
    intensityReentryActive: false, excludeHighTissueStress: false,
    recentThresholdEligible: true,
    makeQuality: makeQualitySession,
  }
  placeQuality(args)
  return { sessions, used, longDay }
}

const qualityDays = (s: Partial<Record<Day, Session>>, longDay: Day): Day[] =>
  (Object.keys(s) as Day[]).filter(d => d !== longDay)

describe('ADR-027 B4u — placeQuality', () => {
  // ⚠️ THE POPULATION ARM. Every arm below is conditional on a session being placed, so a
  // function that placed nothing would pass all of them. This is what stops that.
  it('places the week\'s quality session, so no arm below is vacuous', () => {
    const { sessions, longDay } = run()
    const q = qualityDays(sessions, longDay)
    expect(q.length, 'no quality session placed — every arm below would be vacuous').toBe(1)
    expect(sessions[q[0]]!.type).toBe('quality')
  })

  it('§6/§8/§18 — the quality day is never closer to the long run than the configured gap', () => {
    let checked = 0
    for (const longDay of ['sat', 'sun', 'thu', 'wed'] as Day[])
      for (const days of [3, 4, 5, 6])
        for (const phase of ['base', 'build', 'peak', 'taper'] as const)
          for (const budgets of [null, { mon: 30, tue: 30, wed: 90, thu: 45, fri: 30 },
            { mon: 90, tue: 40, wed: 30, thu: 30, fri: 35 }]) {
            const { sessions } = run({ longDay, days, phase, budgets, quality: 2 })
            for (const d of qualityDays(sessions, longDay)) {
              checked++
              expect(dayGap(d, longDay), `${phase} wk, long ${longDay}, quality ${d}`)
                .toBeGreaterThanOrEqual(MIN_GAP)
            }
          }
    expect(checked, 'nothing was compared').toBeGreaterThan(40)
  })

  it('§8/CD-20 — below the training-day floor the week never carries two quality sessions', () => {
    const floor = GENERATION_CONFIG.MIN_TRAINING_DAYS_FOR_SECOND_QUALITY
    let below = 0
    for (const days of [2, 3, 4, 5, 6]) {
      const { sessions, longDay } = run({ days, phase: 'peak', quality: 2 })
      const n = qualityDays(sessions, longDay).length
      if (days < floor) { below++; expect(n, `${days} days`).toBeLessThanOrEqual(1) }
    }
    expect(below, 'no case sat below the floor — the arm proved nothing').toBeGreaterThan(0)
  })

  it('never places on a blocked day, and never twice on one day', () => {
    for (const blocked of [['wed'], ['wed', 'thu'], ['tue', 'wed', 'thu']] as Day[][]) {
      const { sessions, used, longDay } = run({ blocked, quality: 2, days: 5 })
      for (const d of qualityDays(sessions, longDay)) expect(blocked).not.toContain(d)
      expect(new Set(used).size, 'a day was used twice').toBe(used.length)
    }
  })

  it('UX-WIZARD-01 Stage B — with day budgets the quality session takes the roomiest eligible day', () => {
    // Friday is the only generous day AND is far enough from a Sunday long run, so the swap has
    // exactly one correct answer. Without Stage B the preference order would pick Wednesday.
    const budgets = { mon: 30, tue: 30, wed: 30, thu: 30, fri: 120 }
    const { sessions, longDay } = run({ budgets, longDay: 'sun', days: 4, quality: 1 })
    expect(qualityDays(sessions, longDay)).toEqual(['fri'])
  })

  it('no quality is placed when the week carries none', () => {
    const { sessions, longDay } = run({ quality: 0 })
    expect(qualityDays(sessions, longDay)).toEqual([])
  })
})
