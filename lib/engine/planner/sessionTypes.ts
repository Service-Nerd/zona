// FREE — infrastructure. ADR-027 B4p (ADR027-B4P-SESSION-TYPES): the week's session-type decision.
//
// 🔑 FOURTH SEAM OUT OF `buildWeekSessions`, and the cleanest left on the CORRECTED surface table
// (B4o re-measured it: which-types 11, was 15). 110 lines, reads ELEVEN values, declares THIRTEEN
// locals — and only SIX of those are read downstream, two of which (`sessions`, `used`) are the
// accumulators the rest of the function builds into and are initialised by the caller. So the real
// return is a DECISION: how many days this week has, and how many quality sessions it gets.
//
// 🔑 THAT MAKES THIS THE FIRST SEAM WHOSE OUTPUT IS A DECISION RATHER THAN A SESSION OR A NUMBER,
// which is the shape ADR-027's L4 explanation layer (B5) will need: "why does this week have one
// quality session" is answerable from `{ daysAvailable, includeQualityCount }` plus the reasons
// below, and is not answerable from the finished week.
//
// ⚠️ `qualityCountInPeak` IS A LEGACY ALIAS and the code says so ("legacy variable name for
// downstream"): it is assigned `includeQualityCount` verbatim. Kept at the CALL SITE rather than
// collapsed, because collapsing it touches downstream references and that is not an extraction.
//
// ⚠️ ONE DECLARED SUBSTITUTION. `hasVolumeCappedInjury(input)` → `hasVolumeCappedInjuryHistory(
// input.injury_history)`. 📐 I checked whether the private one was a duplicate — it is NOT: it is a
// deliberate adapter (`INJURY-GUARD-PREDICATE-01`) that delegates to exactly this owner so the
// producer and four checkers cannot hold different ideas of §12's scope. Calling the owner directly
// is what the adapter does, one hop fewer, and it keeps L3 off a `ruleEngine.ts` private.
//
// ⚠️ Byte-identity is not the proof (see `planner/raceWeek.ts`); `verify:parity` is, with the caveat
// that grid carries.

import { GENERATION_CONFIG, type RaceDistanceKey } from '@/lib/plan/generationConfig'
import { deloadVolumeFraction } from '@/lib/plan/deloadCadence'
import { qualityCeilingFor } from '@/lib/plan/qualityCeiling'
import { hasVolumeCappedInjuryHistory } from '@/lib/plan/injuryScope'
import type { FitnessLevel } from '@/lib/plan/fitnessAssessment'
import type { GeneratorInput, GeneratorPhase, Phase } from '@/types/plan'

export interface WeekSessionTypes {
  /** Training days this week can hold: the MINIMUM of the runner's stated days, the open days after
   *  blocked ones, the §-capped weekly maximum, and — the term that actually binds for a low-volume
   *  runner, and which this line omitted — `daysVolumeCanFill` (§52b / INPUT-FLOOR-01). */
  daysAvailable: number
  /** Quality sessions this week gets, after the fitness ceiling. 0 means none. */
  includeQualityCount: number
}

/**
 * How many days this week has, and how many quality sessions it gets.
 *
 * The decision the rest of the week is built against. Reads the week's phase and
 * volume plus the runner's level and injury history; writes nothing.
 */
export function decideWeekSessionTypes(a: {
  weekN: number
  phase: GeneratorPhase
  phases: Phase[]
  isDeload: boolean
  weeklyKm: number
  input: GeneratorInput
  fitness: FitnessLevel
  intensityFitness: FitnessLevel
  blocked: Set<string>
  distKey: RaceDistanceKey
  injuryVolumeCapped: boolean
}): WeekSessionTypes {
  const { weekN, phase, phases, isDeload, weeklyKm, input, fitness, intensityFitness,
    blocked, distKey, injuryVolumeCapped } = a
  // ── Determine which session types to include ──────────────────────────────
  // CoachingPrinciples §64 — cap at six training days so every week keeps a rest
  // day. A runner selecting 7 available days is telling us their schedule, not
  // asking for seven runs. Enforced by INV-PLAN-WEEK-HAS-REST-DAY.
  // §52b (INPUT-FLOOR-01) — a training day must be able to carry a real session.
  //
  // A runner on 12km a week who selects seven days gets seven ~1.7km jogs, and
  // no session in the week does anything: the quality session falls under
  // MIN_SESSION_DISTANCE_KM and the long run is barely longer than the rest.
  // The same 12km over three days is a training week.
  //
  // Does NOT override life-first (§18) — the runner's availability is unchanged
  // and honoured. This declines to SPREAD volume across days it cannot fill.
  // Never below 3 days: at or under that, §52's low-day rule already owns the
  // shape and downgrades the plan to maintenance with its own note.
  // DELOAD-INVERSION-01 part 3 (§3/§1, Coaching Board 2026-09-06) — a deload is
  // shorter runs on the SAME frequency, not fewer runs (a recovery week keeps the
  // rhythm). Since DELOAD-INVERSION-01 correctly deepened the deload curve, the
  // raw `weeklyKm/MIN_KM` would drop the deload's day count and strip easy runs —
  // which shrinks §1's running-session denominator and inflates the quality share
  // (measured on 50K low-volume plans). Gross the deload volume back up to the
  // pre-deload level for the DAY-COUNT only (the sessions are still sized to the
  // real, reduced `weeklyKm` downstream, so volume still drops). Recovery weeks
  // thus keep the surrounding weeks' frequency.
  // Same owner as the cut above — this DIVIDES by it, so if the two ever read
  // different depths the gross-up recovers a volume that was never cut.
  const dayCountKm = isDeload ? weeklyKm / deloadVolumeFraction(hasVolumeCappedInjuryHistory(input.injury_history)) : weeklyKm
  const daysVolumeCanFill = weeklyKm > 0
    ? Math.max(GENERATION_CONFIG.MIN_TRAINING_DAYS_VOLUME_FLOOR, Math.floor(dayCountKm / GENERATION_CONFIG.MIN_KM_PER_TRAINING_DAY))
    : input.days_available

  const daysAvailable = Math.min(
    input.days_available,
    7 - blocked.size,
    GENERATION_CONFIG.MAX_TRAINING_DAYS_PER_WEEK,
    daysVolumeCanFill,
  )
  // ⚠️ "distKey is hoisted above the race-week branch for §39 use" — that warning guarded
  // `ruleEngine.ts`'s STRUCTURE and there is no race-week branch in this module (B4m moved it to
  // `planner/raceWeek.ts`). `distKey` arrives as a parameter; the hoist it protected is the
  // caller's problem and is stated there.

  // Quality count for this week — config-driven (CoachingPrinciples §1, §6, §8).
  // Taper retains intensity per TAPER_QUALITY_PER_WEEK[distKey].
  // §110 Amendment 2 — a beginner who set a TIME TARGET has a ceiling of 1, not
  // 0; finish-goal beginners are unchanged. `qualityCeilingFor` is the single
  // owner, shared with INV-PLAN-QUALITY-PER-WEEK so producer and checker cannot
  // disagree about the ceiling.
  const fitnessCeiling = qualityCeilingFor(intensityFitness, input.goal, weeklyKm)
  let plannedQuality = 0
  if (phase === 'taper') {
    const taperPhase = phases.find(p => p.name === 'taper')!
    const taperIdx = weekN - taperPhase.start_week
    const arr = GENERATION_CONFIG.TAPER_QUALITY_PER_WEEK[distKey]
    plannedQuality = arr[Math.min(taperIdx, arr.length - 1)] ?? 0
  } else if (phase === 'peak' && !isDeload) {
    // §79 (2026-09-02) — the COUNT of quality sessions is a LOAD decision, so it
    // keys off the STRUCTURAL level, not the intensity allowance. A second hard
    // session in a week is tonnage, and §79 is explicit that agency raises
    // intensity, never tonnage. The intensity level still governs how hard each
    // session is (`fitnessCeiling` above, and catalogue selection) — it just
    // cannot add one.
    //
    // Before this, a runner on 12 km/week declaring `experienced` got 2 peak
    // quality sessions on a beginner structure. That took plan-wide quality from
    // 9 to 11 against a threshold pool of 3 rows in build and 2 in peak/taper,
    // which no arrangement can spread inside §53's variety cap — 109 violations
    // across the property grid.
    // DELOAD-INVERSION-01 part 2a (Coaching Board 2026-09-06) — §8's second peak
    // quality YIELDS to §2's injury cap. A knee/shin-history runner's peak week
    // must fit the injury-capped curve at DELIVERY, and the least-harm lever is the
    // quality COUNT (Willy: it sheds the sharpest — intensity — load; the race-
    // anchored long run is protected by §52). One peak quality, never two, for an
    // injury-capped runner; an experienced runner without that history keeps two.
    plannedQuality = (fitness === 'experienced' && !injuryVolumeCapped) ? 2 : 1
  } else if (phase === 'build' && !isDeload) {
    plannedQuality = 1
  }
  // base = 0; deload weeks (non-peak/taper) = 0

  // §110 (Coaching Board 2026-09-16, CB-HSR-AVOID-01) — `avoid` is a FLOOR,
  // not a switch. This line used to read `plannedQuality = 0` for the whole
  // plan. It now CAPS. See GENERATION_CONFIG.HARD_AVERSE_QUALITY_PER_WEEK_MAX
  // for the five-seat reasoning and why 1 is the value §96's precedent forces.
  //
  // ACHILLES REMOVED — it was a defect against §21, not a coaching choice.
  // §21 prescribes SUBSTITUTION for hill-restricting injuries ("Substitutes are
  // progression runs or flat tempo at equivalent intensity"), and that is
  // ALREADY WIRED: `excludeHillSessions` (in `planner/qualityPlace.ts` since ADR-027 B4u; it was
  // in `ruleEngine.ts`, and the line number this comment once carried was ~250 lines stale before
  // it even crossed files, so this names the MODULE and not a line) filters hill rows out of
  // `selectCatalogueSession()` using HILL_RESTRICTING_INJURIES, which contains
  // 'achilles'. This line then deleted the flat session §21 had just
  // substituted — the engine satisfied §21 and overrode itself 400 lines later,
  // for 756 plans. Willy, decisive: tendinopathy management is progressive
  // LOADING, not unloading; the hill exclusion is right because the eccentric
  // load at the top of each rep is the aggravator, and flat tempo is not.
  // Removing it needs no principle change — §21 already says the right thing.
  if (input.hard_session_relationship === 'avoid') {
    plannedQuality = Math.min(plannedQuality, GENERATION_CONFIG.HARD_AVERSE_QUALITY_PER_WEEK_MAX)
    // §110 Am.1 reduces the DOSE, not the count — see `qualKmPerSession` in `ruleEngine.ts` (NOT
    // "below": it never moved) for why the frequency lever was built, measured and withdrawn.
  }

  // Apply the fitness ceiling. ⚠️ The old comment here read "beginner = 0,
  // intermediate/experienced = 2" and that is NOT what `qualityCeilingFor` does:
  // §110 Amendment 2 returns 1 for a beginner whose `goal` is `time_target`,
  // which the block 25 lines above states correctly. Pre-existing, carried in by
  // the move, and corrected here rather than left to read as doctrine.
  const includeQualityCount = Math.min(plannedQuality, fitnessCeiling)
  // 🔴 `includeQuality` and `qualityCountInPeak` ARE NOT DECLARED HERE, and the first cut of this
  // module declared both and used neither — dead, because the live copies are derived at the call
  // site. Nothing catches an unused local (`noUnusedLocals` is off; `verify:hooks` is react-hooks
  // only), and the header's "kept at the CALL SITE" read as "not in this file" while they were.
  // Code review found it.

  // STRENGTH-ENGINE-01 (ADR-024): the run engine no longer schedules strength.
  // The separate strength engine reads the plan and places sessions around it.

  return { daysAvailable, includeQualityCount }
}
