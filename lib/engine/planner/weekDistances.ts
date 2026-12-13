// FREE - infrastructure. ADR-027 B4t (ADR027-B4T-WEEK-DISTANCES): the WITHIN-week distance split.
//
// SEVENTH seam out of `buildWeekSessions`, and the one the six before it kept deferring to. It is
// the banner the old function called "0. Volume distribution": given a week's kilometres, how far
// is the long run, how far is each easy run, and how big is the hard part.
//
// NOT `volumeQualitySplit.ts` AND NOT `composeWeekVolumes.ts`, and the names are close enough to
// need saying. `composeWeekVolumes` decides how many kilometres each WEEK carries (the ramp, the
// deloads, the taper). `applyV1VolumeQualityStimulusSplit` is a plan-level pass over that curve.
// THIS decides how one week's kilometres divide between its runs. Three different questions.
//
// A PURE TRANSFORM: 16 values in, 6 out, and it writes neither `sessions` nor `used`. That is
// why it was reachable at all - every other candidate inside that function mutates the week.
//
// MEASURED, NOT INHERITED: the seam was filed as 212 lines and is 215 (2096-2310 of `7358`).
// `CLAUDE.md`'s "an item is a snapshot" applies to my own plan published an hour earlier.
//
// WHAT STAYED AT THE CALL SITE, DELIBERATELY: `minRatio`, `precision` and `minDist`. All three are
// read after this seam as well as inside it. The first two are direct `GENERATION_CONFIG` reads -
// config IS the owner, so a second read is not a second answer. `minDist` calls
// `sessionFloorsFor`, the declared owner (CB-SUBFLOOR-ADMIT-01); calling an owner twice with the
// same argument is not `DELOAD-OWNER-01`'s shape, re-deriving its table would be.
//
// WHY `peakWeeksTotal` IS RETURNED FROM A FUNCTION ABOUT DISTANCES. It is §93's peak-phase
// length, computed here because `qualKmPrimary` needs `primaryCat` which needs it, and read again
// downstream by the second `preferredQualityCategory` call. Returning it is the alternative to
// deriving the same phase span twice, which is the fault `DELOAD-OWNER-01` removed. It is listed
// under its own heading in the result for that reason, not mixed in with the kilometres.
//
// `isRaceWeek` IS THREADED AND IS PROVABLY FALSE HERE. `buildWeekSessions` returns for race week at
// its §77 guard, long before this. `longRunFit.ts:96` already records the parameter as dead on this
// path. It is passed through unchanged: dropping it would be a correct simplification and a
// decision of its own, and this brick is a move.
//
// ONE DECLARED RELOCATION, otherwise the body is byte-identical to `5d568419`. The four-line note
// beginning "`easyKm` here is provisional" sat after the last statement; it describes the value
// this function now RETURNS, so it is the doc comment on that field. Nothing else moved, and
// `longKm`/`easyKm` stay `let` locals assigned exactly as before rather than becoming parameters.
//
// WHAT BYTE-IDENTITY DOES NOT PROVE, because a seam gains a parameter list: the 16 arguments are
// bound correctly. `verify:parity` over 6,210 is what stands behind that, and the grid varies
// distance, tier, injury profile, level and volume - so every branch below except the weeks-1-2
// early cap (which needs `longest_recent_run_km`, which the grid does set) is reached.

import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import { durationForMainSet } from '@/lib/plan/sessionFormat'
import { sessionFloorsFor } from '@/lib/plan/sessionFloors'
import { rampedSpecificityFloor } from './longRunCaps'
import { fitLongRunToWeek } from './longRunFit'
import { preferredQualityCategory } from './qualityCategory'
import type { RaceDistanceKey } from '@/lib/plan/generationConfig'
import type { PaceGuide } from '@/lib/plan/paceBands'
import type { GeneratorInput, GeneratorPhase, Phase } from '@/types/plan'

type PhaseType = GeneratorPhase

export interface WeekDistanceRequest {
  weekN: number
  phase: PhaseType
  phases: Phase[]
  /** This week's kilometres, from `composeWeekVolumes`. */
  weeklyKm: number
  isDeload: boolean
  /** Provably `false` on this path - see the header. Threaded to `fitLongRunToWeek` unchanged. */
  isRaceWeek: boolean
  input: GeneratorInput
  distKey: RaceDistanceKey
  pace: PaceGuide
  /** From `decideWeekSessionTypes` (B4p). */
  daysAvailable: number
  /** From `decideWeekSessionTypes` (B4p). Zero means no quality this week (§8 beginners in base). */
  includeQualityCount: number
  buildRotationIndex: number
  vo2MustOpenBuild: boolean
  peakRotationIndex: number
  vo2BuildSlotIndex: number | undefined
  intensityReentryActive: boolean
  /** §89 Am. 2 — a tendon history's onset week: the long run may not grow past this (the last loading week's long
   *  run). Set by the week loop, which owns "which quality week is this"; absent on every other week. */
  tendonOnsetLongCapKm?: number
}

export interface WeekDistances {
  /** The long run, after §24/§35/§80's floors, §114's fit and the floor-rounding. */
  longKm: number
  /** Provisional, and the caller must treat it so: it informs the long-vs-easy invariant
   *  above. The actual placement value is re-derived after long/quality/strength
   *  are placed (see §4) so freed-up volume from un-placed planned sessions
   *  (e.g. qual2 with no eligible day) flows to the easy slots that fill them. */
  easyKm: number
  /** Per quality slot, before the VO2max ceiling. The secondary slot is a fraction of it. */
  qualKmPerSession: number
  /** The primary slot, with SC-10/CD-14's VO2max main-set ceiling applied. */
  qualKmPrimary: number
  /** §80 (D3) - this week carries a finish-goal peak long run, so the run-walk permission attaches. */
  isFinishGoalPeakLongRun: boolean
  /** §93's peak-phase length. Returned rather than re-derived downstream - see the header. */
  peakWeeksTotal: number
  /** §89 Am. 2 - the tendon onset cap shortened this week's long run (false when a race floor or the phase kept it). */
  tendonCapBound: boolean
}

/**
 * CoachingPrinciples §9 - the long run is the longest run of the week.
 *
 * Computes the week's distances FIRST so that invariant can be enforced before anything is placed:
 * low-day-count plans used to produce easy runs longer than the long run, because
 * `weekly - longFraction` was crammed into few easy slots.
 */
export function computeWeekDistances(req: WeekDistanceRequest): WeekDistances {
  const { weekN, phase, phases, weeklyKm, isDeload, isRaceWeek, input, distKey, pace } = req
  const { daysAvailable, includeQualityCount } = req
  const { buildRotationIndex, vo2MustOpenBuild, peakRotationIndex } = req
  const { vo2BuildSlotIndex, intensityReentryActive } = req

  const longRunPct       = GENERATION_CONFIG.LONG_RUN_PCT_OF_WEEKLY_VOLUME[phase]
  const qualPct          = GENERATION_CONFIG.QUALITY_SESSION_PCT_OF_WEEKLY
  // CD-3 / §8 — quality grows by duration across build+peak (intensity held).
  // Centred on 1.0 so the plan's total intensity budget is unchanged.
  let qualProgression = 1
  if (phase === 'build' || phase === 'peak') {
    const buildStart = phases.find(p => p.name === 'build')?.start_week
    const peakEnd    = phases.find(p => p.name === 'peak')?.end_week
    if (buildStart != null && peakEnd != null && peakEnd > buildStart) {
      const t = Math.min(1, Math.max(0, (weekN - buildStart) / (peakEnd - buildStart)))
      qualProgression = 1 + (GENERATION_CONFIG.QUALITY_PROGRESSION_RANGE_PCT / 100) * (t - 0.5)
    }
  }
  // §110 Am.1 (CB-HSR-AVOID-01 second sitting) — `avoid` gets a SMALLER quality
  // session, not fewer of them. This is the lever that reaches an intermediate,
  // who never earns the 2/week the per-week cap bites on.
  //
  // ⚠️ THE FREQUENCY LEVER WAS BUILT, MEASURED AND WITHDRAWN, and why is the
  // transferable part. Skipping alternate BUILD weeks collided with three
  // separately-ratified rules in succession: §5's VO2max adaptation deadline
  // (on a 14-week 10K the natural slot lands EXACTLY on the deadline, so any
  // earlier skip fires INV-PLAN-VO2MAX-ONSET), §53's variety cap (a thinner
  // rotation repeats `tempo_continuous` — 61 new errors), and §79's intensity
  // re-entry window (264 new errors). Each fix produced the next collision.
  //
  // The build rotation is tightly coupled — §5's deadline, §22's rename, §53's
  // variety and §79's window all key off its index and calendar position — so
  // removing half its weeks perturbs all four. Three collisions from one lever
  // is a signal the lever is wrong, not that a fourth patch is needed.
  //
  // DOSE is the one axis nothing else keys on. Freed distance returns to the
  // easy runs through §9's re-derivation, which VOL-SHORTFALL-01 measured as
  // volume-preserving, so the week is the same size and only the hard part of
  // it is smaller. That is what "spared" should mean (§96 line 4771), and what
  // McMillan asked for: the runner who says the last one hurt gets a SHORTER
  // one, not a later one.
  const hardAverseDose = input.hard_session_relationship === 'avoid'
    ? GENERATION_CONFIG.HARD_AVERSE_QUALITY_DOSE_PCT / 100
    : 1
  const qualKmPerSession = weeklyKm * (qualPct / 100) * qualProgression * hardAverseDose

  // SC-10 / CD-14 — VO2max main-set ceiling. Sizing quality as a share of weekly
  // volume makes the hardest session GROW into peak (§8, measured p50 25 min).
  // VO2max is the least sustainable per minute, so its main set is capped in
  // ABSOLUTE minutes, converted to a distance here via I-pace (the pace the flat
  // vo2max session is priced at — see makeQualitySession). Only the PRIMARY slot
  // is ever vo2max in practice (peak 5K/10K and the build rotation put vo2max
  // primary; a second slot is the softer category). The freed distance returns
  // to the week through the §9 easy redistribution below — VOL-SHORTFALL-01 proved
  // that preserves total weekly volume, which is why a ceiling succeeds where the
  // percentage attempt (which was reasoned to lose volume) failed. Effort-governed
  // hills are priced at easy pace, so this leaves them longer — deliberately, they
  // are lower impact (SC-09) and not the work this ceiling exists to bound.
  // §93 — the peak phase's length, derived from the phases array this function
  // already receives rather than passed in, so it cannot disagree with the
  // boundaries every other consumer reads. Deload weeks are NOT subtracted: the
  // allowance is a share of the phase, and a deload inside peak is excluded from
  // the rotation by the caller (isRotatingPeakWeek), so subtracting here would
  // discount it twice.
  const peakPhase = phases.find(p => p.name === 'peak')
  const peakWeeksTotal = peakPhase ? Math.max(0, peakPhase.end_week - peakPhase.start_week + 1) : 0

  const primaryCat = preferredQualityCategory(
    phase, distKey, input.goal === 'time_target', buildRotationIndex, vo2MustOpenBuild,
    peakRotationIndex, peakWeeksTotal, vo2BuildSlotIndex, intensityReentryActive)
  const vo2maxCapKm = durationForMainSet(GENERATION_CONFIG.VO2MAX_MAIN_SET_MAX_MINS) / pace.minPerKmInterval
  const qualKmPrimary = primaryCat === 'vo2max'
    ? Math.min(qualKmPerSession, vo2maxCapKm)
    : qualKmPerSession
  const secondaryFrac    = GENERATION_CONFIG.SECONDARY_QUALITY_PCT_OF_PRIMARY / 100
  // Per-slot, and ZERO when the week carries no quality (beginners in base, §8) —
  // the old `count × qualKmPerSession` handled that by multiplying by 0; the
  // per-slot sum must reproduce it or a phantom quality volume is stolen from the
  // easy runs (which silently shrank beginner base weeks and flipped a plan's
  // volume_profile).
  const totalQualVol     = includeQualityCount === 0
    ? 0
    : qualKmPrimary + (includeQualityCount > 1 ? qualKmPerSession * secondaryFrac : 0)
  const easyCount        = Math.max(0, daysAvailable - 1 - includeQualityCount)

  let longKm = weeklyKm * (longRunPct / 100)
  let easyKm = easyCount > 0 ? Math.max(0, weeklyKm - longKm - totalQualVol) / easyCount : 0

  // Long-vs-easy invariant (CoachingPrinciples §9): long must be at least
  // LONG_RUN_MIN_RATIO_VS_EASY × the easy distance. When the natural
  // distribution would invert this (low-volume / low-day plans), redistribute
  // while preserving total weekly volume.
  const minRatio = GENERATION_CONFIG.LONG_RUN_MIN_RATIO_VS_EASY
  if (easyCount > 0 && longKm < easyKm * minRatio) {
    // longKm = easyKm × R; total = longKm + easyKm × N + qualVol = weeklyKm
    //   → easyKm × (R + N) = weeklyKm − qualVol
    easyKm = (weeklyKm - totalQualVol) / (minRatio + easyCount)
    longKm = easyKm * minRatio
  }

  // Apply caps after redistribution.
  //
  // 🔴 THE GUARD USED TO BE `> 0`, WHICH SKIPPED THE CAP ENTIRELY FOR THE ONE
  // RUNNER IT MATTERS MOST TO (§10 Amendment, Coaching Board 2026-10-09,
  // `WIZARD-ZERO-VOLUME-REFUSAL-01`). A declared zero is a reachable slider
  // position (`WIZARD_VOLUME_RULER.LONGEST_RUN_KM_MIN` is 0), so it is an answer
  // — *I have not run* — and reading it as "unknown" meant the most
  // deconditioned runner received the LARGEST opening long run in the ladder:
  // 12.5 km on a half-marathon plan, against 2.0 km for a runner who declared
  // one kilometre. Measured non-monotonic at exactly that step on all five
  // cohorts tested.
  //
  // ⚠️ THE FLOOR IS PART OF THE CAP, not a competing rule. `minDist.long` is
  // applied AFTER this (`sessionFloorsFor`, see `:3300`), so a cap below the
  // floor is silently discarded — that is the whole mechanism §113 Amendment 1
  // was written about. Taking the max here states the real ceiling instead of
  // one the next pass overrides. **Measured a no-op for every
  // `longest_recent_run_km >= 2`**: `l * 1.10 >= min(5, l)` holds there, so only
  // the sub-2 km band moves, and it moved already via the floor.
  if (weekN <= 2 && typeof input.longest_recent_run_km === 'number') {
    const earlyCap = Math.max(
      input.longest_recent_run_km * GENERATION_CONFIG.WEEK_1_2_LONG_RUN_CAP_MULTIPLIER,
      sessionFloorsFor(input.longest_recent_run_km).long,
    )
    if (longKm > earlyCap) longKm = earlyCap
  }

  // CoachingPrinciples §24, §35 — peak long-run race specificity (tiered).
  // Floor (default) → target (longest_recent supports it) → stretch (persona
  // signals support more aggressive prescription). Selects the highest tier
  // the persona qualifies for; LONG_RUN_CAP_MINUTES still wins below.
  let lrFloorPrinciple = 0
  if ((phase === 'peak' || phase === 'build')
      && !isDeload
      && input.goal === 'time_target'
      && (distKey === 'HM' || distKey === 'MARATHON')) {
    // §35 Amendment 2 (Coaching Board LR-TIER-GATE-RECONCILE-01, 2026-09-15) —
    // TWO RUNGS, NOT THREE. The stretch rung is removed.
    //
    // It was gated on `hard_session_relationship: 'love'` — a self-report about
    // appetite for hard work — with NO training-age floor and only a partial
    // injury test, while §47's exception answers the same question ("can this
    // runner take more long-run load?") requiring no injury at all AND `5yr+`.
    // Two gates, one question, and the weaker one was the one adding distance.
    //
    // It was also INERT: measured across 36 comparable plans, the stretch rung
    // changed the delivered peak long run in 0 of 36, while the target lift moved
    // 33 of 36. Removing it has provably no effect on any runner's plan.
    const floorRatio   = GENERATION_CONFIG.PEAK_LR_RATIO_VS_RACE[distKey]
    const targetRatio  = GENERATION_CONFIG.PEAK_LR_RATIO_TARGET[distKey]
    const recentMeetsFloor = input.longest_recent_run_km >= input.race_distance_km * floorRatio
    const tierRatio = recentMeetsFloor ? targetRatio : floorRatio
    const precisionKm = GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM
    lrFloorPrinciple = Math.ceil((input.race_distance_km * tierRatio) / precisionKm) * precisionKm
    longKm = Math.max(longKm, rampedSpecificityFloor(lrFloorPrinciple, phase, weekN, phases))
  }

  // CoachingPrinciples §80 (D3) — finish-goal HM/marathon long-run floor,
  // expressed in DURATION. §45's ≥85%-of-race-distance floor applies only to
  // time-targeted plans, so a first-timer had no floor at all: the first organic
  // user peaked at 1:46 against a ~2:45 projected finish (64%). §45's own
  // rationale — "the fatigue profile of running for ~2 hours is fundamentally
  // different" — applies more to them, not less.
  //
  // Duration, not distance, because a first-timer is time-on-feet limited rather
  // than aerobically limited, and because the cap that may override this is
  // itself in minutes. Projected finish uses easy pace: a finish-goal runner
  // will not race at threshold, and run-walk is expected.
  // The run-walk permission attaches to every finish-goal peak long run, not
  // only the ones this floor happened to lift — a first-timer facing a two-hour
  // effort needs it either way.
  const isFinishGoalPeakLongRun = (phase === 'peak' || phase === 'build')
    && !isDeload
    && input.goal === 'finish'
    && (distKey === 'HM' || distKey === 'MARATHON')
  if (isFinishGoalPeakLongRun
      && pace.minPerKmEasy > 0) {
    const projectedRaceMins = input.race_distance_km * pace.minPerKmEasy
    const floorMins = projectedRaceMins * GENERATION_CONFIG.FINISH_GOAL_PEAK_LR_RATIO_VS_RACE_DURATION
    const floorKm = floorMins / pace.minPerKmEasy
    longKm = Math.max(longKm, rampedSpecificityFloor(floorKm, phase, weekN, phases))
  }

  // §114 — the long run fits the week it is in; §45's share bound and §9/§40's time cap close it.
  // (The rounding note that used to sit here belongs to `precision`/`floorDist` two lines down:
  // 0.5 km = whole-number-ish display — 11.9 → 12.0, 13.2 → 13.0, 14.7 → 14.5, 8.4 → 8.5.)
  // §114 — the long run fits the week it is in; §9/§40's absolute time cap closes it (ADR-027 B4n).
  longKm = fitLongRunToWeek(longKm, weeklyKm, easyKm, minRatio, input, pace, isRaceWeek)

  const precision = GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM
  // 🔴 `roundDist` DELETED (ADR-027 B4n, 2026-11-29): it was a byte-for-byte
  // re-implementation of `roundDistance` from `sessionDistance.ts`, the DECLARED owner — same
  // `DISTANCE_ROUNDING_PRECISION_KM`, same arithmetic — already imported at the top of this file
  // with SEVEN call sites of its own. Three call sites below now use the owner. `DELOAD-OWNER-01`'s
  // shape: a second implementation agreeing with the first by accident, found only because the
  // §114 extraction had to ask which of this seam's locals the seams after it depend on.
  const floorDist = (n: number) => Math.floor(n / precision) * precision
  // CB-SUBFLOOR-ADMIT-01 — floors resolved FOR THIS RUNNER, not the flat config.
  //
  // `Math.max(floorDist(longKm), minDist.long)` below runs three lines after
  // §45's cap and used to break it: at longest 3 km the cap places 3.3 km
  // (+10%) and the flat 5 km floor overrode it to 5.0 km (+67%). §113 then
  // refused the runner FOR THE LEAP THE FLOOR HAD JUST CREATED. Coaching Board
  // 2026-09-18 vetoed that. Identical to the old constant for every runner at
  // or above the floor — see `sessionFloors.test.ts`'s no-op property.
  const minDist   = sessionFloorsFor(input.longest_recent_run_km)
  // Long run uses floor-rounding so post-round value never exceeds upstream caps
  // (longest_recent × 1.10 in weeks 1-2; LONG_RUN_CAP_MINUTES per distance).
  // Round-nearest would round 8.8 → 9.0 and break the cap by 0.5 km.
  longKm = Math.max(floorDist(longKm), minDist.long)
  // §89 Am. 2 (ACHILLES-QUALITY-ONSET-01) — the week a tendon history meets its first quality session pays with the
  // long run's growth, not the easy runs: no step past last loading week's long run. Only on a week that carries
  // quality, and never in the peak (§47's alternation owns those long runs).
  // ⚠️ It DOES hold below §35 / §80's ramped race floor, deliberately, for this one week: the board measured the
  // hold that way (marathon peak long run unchanged at 69.9%), the ramp resumes the week after, and the post-pass
  // hold cuts the delivered long run regardless. Honouring the floor here was tried in code review and measured:
  // the loop then sized the week around a 19.5 km long run, the post-pass cut it to 11.5, and the easy runs stayed
  // shrunk in 193 of 1,155 board-corpus onset weeks (0 before) — the exact failure this rule exists to prevent.
  let tendonCapBound = false
  if (req.tendonOnsetLongCapKm != null && includeQualityCount > 0 && phase !== 'peak') {
    // Not floor-rounded: the cap is the last week's delivered long run, already on a card step when it was built in
    // km; when it was built in minutes, rounding it down here undershoots that run (measured: 53 wider-corpus plans).
    const capKm = Math.max(req.tendonOnsetLongCapKm, minDist.long)
    tendonCapBound = capKm < longKm
    longKm = Math.min(longKm, capKm)
  }

  return { longKm, easyKm, qualKmPerSession, qualKmPrimary, isFinishGoalPeakLongRun, peakWeeksTotal, tendonCapBound }
}
