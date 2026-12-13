// L3 — the week's session layout: which day carries which session, for one week of the plan.
// ADR-027 B4x, `ADR027-B4X-RECAL-WEEKCOPY`. Moved out of `lib/plan/ruleEngine.ts` unchanged.
import type { Day } from '@/lib/plan/days'
import type { GeneratorInput, GeneratorPhase, Phase, Session } from '@/types/plan'
import { GENERATION_CONFIG, raceDistanceKey } from '@/lib/plan/generationConfig'
import { type FitnessLevel } from '@/lib/plan/fitnessAssessment'
import { sessionFloorsFor } from '@/lib/plan/sessionFloors'
import { type ZoneTargets } from '@/lib/plan/zones'
import { type SessionCatalogueRow } from '@/lib/plan/sessionCatalogueData'
import { placeQuality } from '@/lib/engine/planner/qualityPlace'
import type { PaceGuide } from '@/lib/plan/paceBands'
import { applyWeekdayMinsCap } from '@/lib/engine/planner/weekdayCap'
import { buildRaceWeekSessions } from '@/lib/engine/planner/raceWeek'
import { computeWeekDistances } from '@/lib/engine/planner/weekDistances'
import { applyTimeTrialAndStrides } from '@/lib/engine/planner/timeTrialStrides'
import { decideWeekSessionTypes } from '@/lib/engine/planner/sessionTypes'
import { fillEasyRuns } from '@/lib/engine/planner/easyFill'
import { placeLongRun } from '@/lib/engine/planner/longRunPlace'
import { paceStrToMins } from '@/lib/engine/planner/paceString'
import { makeQualitySession } from '@/lib/engine/planner/qualitySession'
import { blockedDays, hasVolumeCappedInjury } from '@/lib/engine/planner/paceLevel'
import type { Tier } from '@/lib/engine/planner/tier'

type PhaseType = GeneratorPhase

// ─── Week session layout ──────────────────────────────────────────────────────

export function buildWeekSessions(
  weekN: number,
  phase: PhaseType,
  isDeload: boolean,
  deloadWeeksSet: ReadonlySet<number>,
  isRaceWeek: boolean,
  weeklyKm: number,
  input: GeneratorInput,
  zones: ZoneTargets,
  pace: PaceGuide,
  metric: 'distance' | 'duration',
  phases: Phase[],
  tier: Tier,
  catalogue: SessionCatalogueRow[],
  fitness: FitnessLevel,
  goalPace: string | null | undefined,
  totalWeeks: number,
  // SC-07 / CD-16 — index of this week among the build phase's NON-DELOAD
  // weeks, used to rotate the build quality category. Computed by the caller,
  // which owns the deload cadence; deriving it here would duplicate that rule
  // and let the two drift. Deload weeks carry no quality, so counting them
  // would let the rotation skip a beat and drop vo2max out of a build phase.
  buildRotationIndex: number,
  // §93 (CB-SPEC-01) — the peak twin of the above, counted over the peak
  // phase's NON-DELOAD weeks. Same reasoning: the caller owns the deload
  // cadence, so deriving it here would duplicate that rule and let the two
  // drift (DELOAD-OWNER-01).
  peakRotationIndex: number,
  // §97 — see preferredQualityCategory. The rotation index at which VO2max
  // first becomes eligible, given the intensity re-entry window.
  vo2BuildSlotIndex: number | undefined,
  // SC-07 / CD-16 — the adaptation deadline lands on the first build quality
  // week, so the rotation must open on vo2max. Computed once by the caller.
  vo2MustOpenBuild: boolean,
  // §79 vs §5 precedence — is an intensity re-entry window OPEN on this plan?
  // Plan-level, not per-week: `excludeHighTissueStress` says "this week is
  // inside the window", which is false on most weeks of a plan that HAS one.
  intensityReentryActive: boolean,
  // D2 — the level that governs INTENSITY. Equals `fitness` unless the VDOT and
  // volume signals disagreed, in which case `fitness` is the lower (structure:
  // volume, caps) and this is the higher (intensity allowance). See
  // assessFitness().
  intensityFitness: FitnessLevel = fitness,
  // Plan-level flag for the first-threshold cue (§1/Q2). Threaded from
  // generateRulePlan so "first in the plan" persists across weeks. Optional so
  // legacy/test callers keep working (cue simply never places).
  cueCtx?: { thresholdCuePlaced: boolean },
  // §53 (CAT-ULTRA-THIN-01) — plan-level per-row selection tally for least-used
  // rotation. Threaded from generateRulePlan so pool exhaustion persists across
  // weeks; optional so legacy/test callers keep the stateless index.
  rowUsage?: Map<string, number>,
  // §36/§53 anti-repeat tie-break state, threaded with rowUsage.
  rowLast?: Map<string, string>,
  // §79 (2026-08-31) — returning-runner intensity re-entry. When true, the highest
  // tissue-stress quality (VO2max intervals + hill reps, both category 'vo2max')
  // is withheld this week; tempo/threshold carry the load. Set by the caller for a
  // returning/elevated runner's opening weeks. Default false = no restriction.
  excludeHighTissueStress = false,
  // CoachingPrinciples §53 (2026-09-02) — one entry per quality pick: how many
  // rows were eligible for it. `INV-PLAN-QUALITY-VARIETY-FULL-PLAN` needs it to
  // know whether its cap is satisfiable at all (D-21). Per-pick because the pool
  // varies by phase and a plan-level union hides the binding constraint.
  poolSink?: number[],
  // §53 (Coaching Board 2026-09-03) — second eligibility path for
  // min_weekly_km-gated rows. Computed by the caller from ALREADY-BUILT
  // prior weeks (never same-week circular) — see generateRulePlan's main
  // loop. Default false so legacy/test callers keep the flat-floor-only
  // behaviour.
  recentThresholdEligible = false,
  // §135 (WIZARD-ADJUSTED-FOR-YOU-01) — plan-level record that §21 withheld a hill session.
  adjSink?: { hillsWithheld: boolean },
  // §89 Am. 2 — see `WeekDistanceRequest.tendonOnsetLongCapKm`. Absent on every week it does not govern. `bound` is
  // written back: true when the cap actually shortened this week's long run, so the caller counts the held week even
  // if its quality session found no day to sit on.
  tendonOnsetCap?: { capKm: number; bound: boolean },
): Partial<Record<Day, Session>> {
  const blocked = blockedDays(input)
  const distKey = raceDistanceKey(input.race_distance_km)
  // DELOAD-INVERSION-01 (§2 injury cap, Coaching Board 2026-09-06) — the same knee/shin
  // predicate that sets the injury VOLUME cap in buildVolumeSequence. When set,
  // the injury cap is a DELIVERED ceiling, not just a curve one: the peak quality
  // count drops to one (part 2a) and the easy-run COUNT is trimmed to fit the
  // ceiling (part 2b), never the race-anchored long run (§52).
  const injuryVolumeCapped = hasVolumeCappedInjury(input)

  // §77 — race week is its own builder and returns early (ADR-027 B4m).
  if (isRaceWeek) return buildRaceWeekSessions(weekN, input, zones, pace, goalPace)

  // The week's session-type decision — how many days, how many quality (ADR-027 B4p).
  const { daysAvailable, includeQualityCount } = decideWeekSessionTypes({
    weekN, phase, phases, isDeload, weeklyKm, input, fitness, intensityFitness,
    blocked, distKey, injuryVolumeCapped,
  })
  const includeQuality = includeQualityCount > 0
  const qualityCountInPeak = includeQualityCount  // legacy variable name for downstream
  const sessions: Partial<Record<Day, Session>> = {}
  const used: Day[] = []

  // ── 0. Volume distribution ────────────────────────────────────────────────
  // §9's within-week split — how far the long run, each easy run and the hard part are — in
  // `planner/weekDistances.ts` (ADR-027 B4t). Computed FIRST so §9's invariant (the long run is
  // the longest run of the week) is enforced before anything is placed.
  const {
    longKm, easyKm, qualKmPerSession, qualKmPrimary, isFinishGoalPeakLongRun, peakWeeksTotal, tendonCapBound,
  } = computeWeekDistances({
    weekN, phase, phases, weeklyKm, isDeload, isRaceWeek, input, distKey, pace,
    daysAvailable, includeQualityCount, buildRotationIndex, vo2MustOpenBuild,
    peakRotationIndex, vo2BuildSlotIndex, intensityReentryActive, tendonOnsetLongCapKm: tendonOnsetCap?.capKm,
  })
  if (tendonOnsetCap) tendonOnsetCap.bound = tendonCapBound
  // ⚠️ THESE THREE ARE READ BOTH INSIDE THAT SEAM AND AFTER IT, and they stay here rather than
  // joining the result. `minRatio` and `precision` are direct `GENERATION_CONFIG` reads — config
  // IS the owner, so a second read is not a second answer. `minDist` calls `sessionFloorsFor`,
  // the declared owner (CB-SUBFLOOR-ADMIT-01): calling an owner twice with the same argument is
  // not `DELOAD-OWNER-01`'s shape — re-deriving its table would be.
  const minRatio  = GENERATION_CONFIG.LONG_RUN_MIN_RATIO_VS_EASY
  const precision = GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM
  const minDist   = sessionFloorsFor(input.longest_recent_run_km)
  // ── 1. Long run ───────────────────────────────────────────────────────────
  // §18 Am. 2's day and §25/§24b/§24c/§24d/§80's session, in `planner/longRunPlace.ts` (ADR-027 B4r).
  // It RETURNS the day: the TWO passes after it need it — quality placement (5 reads) and §78/§28's
  // `applyTimeTrialAndStrides`. §9's easy fill does NOT: `fillEasyRuns` is never passed `longDay`.
  const longDay = placeLongRun({
    sessions, used, weekN, phase, phases, isDeload, deloadWeeksSet, longKm, input, blocked,
    distKey, goalPace, isFinishGoalPeakLongRun, intensityFitness, catalogue, tier, metric,
    zones, pace,
  })

  // ── 2. Quality session(s) ─────────────────────────────────────────────────
  // §36/§80/§120, §18 Am. 2's day, §21's hill exclusion, §22's goal-paced week and §8/CD-20's
  // second session, in `planner/qualityPlace.ts` (ADR-027 B4u). The LAST real seam out of this
  // function. It writes `sessions` and `used`, which is why it was the last to move.
  //
  // `goalPaceMins` is parsed HERE rather than inside the seam: `paceStrToMins` is private to this
  // file with seven other call sites, and `paceParse.ts` declares itself the single owner of
  // "pace string → minutes", so giving L3 its own parser would have put a third copy in the tree.
  placeQuality({
    sessions, used, weekN, phase, phases, isDeload, weeklyKm, totalWeeks, input, zones, pace,
    metric, tier, catalogue, distKey, goalPace,
    goalPaceMins: goalPace ? paceStrToMins(goalPace) : null,
    intensityFitness, blocked, daysAvailable, includeQuality, qualityCountInPeak,
    qualKmPrimary, qualKmPerSession, peakWeeksTotal, minDist, longDay,
    buildRotationIndex, peakRotationIndex, vo2BuildSlotIndex, vo2MustOpenBuild,
    intensityReentryActive, excludeHighTissueStress, cueCtx, rowUsage, rowLast, poolSink,
    recentThresholdEligible, makeQuality: makeQualitySession,
    hillWithheldSink: adjSink,
  })

  // §9 — fill the week's remaining slots with easy runs (ADR-027 B4q).
  fillEasyRuns({ sessions, used, weekN, weeklyKm, easyKm, longKm, minDist, minRatio, precision,
    blocked, injuryVolumeCapped, input, metric, zones, pace, daysAvailable })

  // §78's recalibration time trial and §28's strides (ADR-027 B4o).
  applyTimeTrialAndStrides({ sessions, weekN, phase, isDeload, isRaceWeek, blocked, longDay, input,
    zones, pace, fitness, excludeHighTissueStress, adjSink })

  // ── 5. Honour max_weekday_mins constraint ────────────────────────────────
  applyWeekdayMinsCap(sessions, input)

  return sessions
}
