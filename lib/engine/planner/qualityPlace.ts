// FREE - infrastructure. ADR-027 B4u (ADR027-B4U-QUALITY-PLACE): the week's quality session(s).
//
// THE LAST REAL SEAM OUT OF `buildWeekSessions`, and the one every brick since B4c named as what
// was left. It is the banner the old function called "2. Quality session(s)": which day the hard
// session lands on, which catalogue row it draws, and whether the week carries a second one.
//
// MEASURED, NOT INHERITED: filed as "quality 280", re-derived at 271 lines on the day it moved.
// `CLAUDE.md`'s "an item is a snapshot" applies to my own notes too, and the note was four bricks
// old. ⚠️ TWO LINE RANGES ARE BOTH TRUE AND NEITHER ALONE IS: the block was 2125-2395 of 7,162 in
// `e09307fe`, and 2013-2283 of 7,051 after the anchor predicates below left the file. The first
// cut of this header published the second pair against the first file and code review caught it.
//
// WHAT IT OWNS, in the order the body runs:
//   - §36 / §80 / §120 Am. 2 - the taper's threshold-vs-sharpener alternation, including SC-04's
//     sole-taper-week case where alternation has nothing to alternate with.
//   - §18 Am. 2 / §6 / §8 - the day, excluding days too close to the long run BEFORE choosing
//     rather than choosing and then rejecting (which used to drop the week's only quality).
//   - UX-WIZARD-01 Stage B - the day-budget swap, onto a day that is itself eligible.
//   - §21 - the hill exclusion, through `hasHillRestrictingInjury`, the declared owner.
//   - CAT-ROW-ELIGIBILITY-01 - the resolvable-anchor gate, built from `resolveAnchorPace` so the
//     gate and the sizing cannot disagree about whether a pace exists.
//   - §22 + Am. 3 - the goal-paced week and the rep-only pool, offered FIRST rather than swapped
//     in afterwards, because the selector records each pick in `rowUsage` / `rowLast` / §53's
//     pool sizes and a discarded pick would skew all three.
//   - §8 / CD-20 / SC-01 / §93 / §79 / SC-10 - the second quality session: whether the week can
//     carry it, which day, which category, and what size.
//
// NOT A PURE TRANSFORM, unlike `weekDistances.ts`. It writes `sessions` and pushes to `used`, so
// it takes both and mutates them exactly as the inline code did. That is why it was the last seam
// out: every earlier candidate either returned a value or wrote nothing.
//
// ONE DECLARED EDIT, otherwise the body is byte-identical to `e09307fe`. The line
// `const goalPaceMins = goalPace ? paceStrToMins(goalPace) : null` is gone and `goalPaceMins`
// arrives as an argument. `paceStrToMins` is private to `ruleEngine.ts` with seven other call
// sites, and parsing a pace string is not this module's job - importing it would have put a
// second parser one import away from `paceParse.ts`, which declares itself the single owner of
// exactly that operation. See `PACE-PARSE-SECOND-COPY-01` for the copy that already exists.
//
// `makeQualitySession` ARRIVES AS A CALLBACK. Its type is now the real builder's (`typeof`), since B4v moved
// the builder into L3; it was a mirrored shape while the builder lived in `ruleEngine.ts`. Same reasoning as
// `vo2Onset.ts`'s `resizeForPhase`: this module stays ignorant of pace and zone construction, and there is
// exactly one answer to "how big is this session".
//
// WHAT BYTE-IDENTITY DOES NOT PROVE, because a seam gains a parameter list: that the 29
// arguments are bound correctly. An equivalence run over the cohort grid is what stands behind
// that, plus `verify:parity` over 6,210 - and parity is the weaker of the two here, because its
// grid fixes `day_budgets` unset, so the Stage B swap above is unreachable on every one of its
// rows. The equivalence test sets it.
//
// ⚠️ THERE ARE 39 ARGUMENTS, NOT 29. The first cut of this header said 29 and code review counted
// the type. A number in a comment drifts the moment the parameter list moves, which is why the
// call-site bind below is the thing that actually holds.

import { GENERATION_CONFIG, type RaceDistanceKey } from '@/lib/plan/generationConfig'
import { DAY_ORDER, dayGap, firstAvailableDay, type Day } from '@/lib/plan/days'
import { hasHillRestrictingInjury } from '@/lib/plan/neuromuscular'
import { roundDistance } from '@/lib/plan/sessionDistance'
import { weekdayBudgetFor } from '@/lib/plan/weekdayOverrunNote'
import { pickWithinWeekdayCap, firstWithinWeekdayCap } from './weekdayCapPick'
import type { makeQualitySession } from './qualitySession'
import { PACE_ANCHORS } from '@/lib/plan/sessionStructureV2'
import type { SessionFloors } from '@/lib/plan/sessionFloors'
import type { FitnessLevel } from '@/lib/plan/fitnessAssessment'
import type { PaceGuide } from '@/lib/plan/paceBands'
import type { ZoneTargets } from '@/lib/plan/zones'
import type { GeneratorInput, GeneratorPhase, Phase, Session } from '@/types/plan'
import {
  selectCatalogueSession, requiredPaceAnchors, rowFitsLevel, isRepStructured,
  type SessionCatalogueRow, type CatalogueCategory,
} from '@/lib/plan/sessionCatalogueData'
import { resolveAnchorPace, hasMixedWorkAnchors, hasCvAnchoredWork } from './qualityAnchors'
import { preferredQualityCategory } from './qualityCategory'

/** B4x: `Tier` has one owner, `./tier` (it was a local copy, because `ruleEngine.ts` held it and L3 may not import that). */
import type { Tier } from './tier'

/**
 * `makeQualitySession`'s own type (B4x, after code review). B4v moved the builder into L3
 * (`./qualitySession.ts`), so the reason for the mirrored shape that stood here, that it lived in
 * `ruleEngine.ts` which L3 may not import, is gone, and with it the residual that shape carried: a
 * field ADDED to the real builder is now visible here, because this IS the real builder's type.
 */
export type MakeQualitySession = typeof makeQualitySession

export type PlaceQualityArgs = {
  sessions: Partial<Record<Day, Session>>
  used: Day[]
  weekN: number
  phase: GeneratorPhase
  phases: Phase[]
  isDeload: boolean
  weeklyKm: number
  totalWeeks: number
  input: GeneratorInput
  zones: ZoneTargets
  pace: PaceGuide
  metric: 'distance' | 'duration'
  tier: Tier
  catalogue: SessionCatalogueRow[]
  distKey: RaceDistanceKey
  goalPace: string | null | undefined
  goalPaceMins: number | null
  intensityFitness: FitnessLevel
  blocked: Set<Day>
  daysAvailable: number
  includeQuality: boolean
  qualityCountInPeak: number
  qualKmPrimary: number
  qualKmPerSession: number
  peakWeeksTotal: number
  minDist: SessionFloors
  longDay: Day
  buildRotationIndex: number
  peakRotationIndex: number
  vo2BuildSlotIndex: number | undefined
  vo2MustOpenBuild: boolean
  intensityReentryActive: boolean
  excludeHighTissueStress: boolean
  cueCtx?: { thresholdCuePlaced: boolean }
  rowUsage?: Map<string, number>
  rowLast?: Map<string, string>
  poolSink?: number[]
  recentThresholdEligible: boolean
  makeQuality: MakeQualitySession
  /** §135 — set when §21 removed a hill row a pick could otherwise have taken. */
  hillWithheldSink?: { hillsWithheld: boolean }
}

export function placeQuality(args: PlaceQualityArgs): void {
  const {
    sessions, used, weekN, phase, phases, isDeload, weeklyKm, totalWeeks, input, zones, pace,
    metric, tier, catalogue, distKey, goalPace, goalPaceMins, intensityFitness, blocked,
    daysAvailable, includeQuality, qualityCountInPeak, qualKmPrimary, qualKmPerSession,
    peakWeeksTotal, minDist, longDay, buildRotationIndex, peakRotationIndex, vo2BuildSlotIndex,
    vo2MustOpenBuild, intensityReentryActive, excludeHighTissueStress, cueCtx, rowUsage, rowLast,
    poolSink, recentThresholdEligible, makeQuality, hillWithheldSink,
  } = args
  // ── 2. Quality session(s) ─────────────────────────────────────────────────
  // Catalogue-driven (spec 3.9). Selection deterministic per (weekN, slotIndex).
  // Falls back to inline label when no catalogue row matches (e.g. 5K/10K taper).
  // Spacing reads from MIN_HOURS_BETWEEN_QUALITY_AND_LONG (spec 3.11).
  const minDaysBetweenQualLong = Math.ceil(GENERATION_CONFIG.MIN_HOURS_BETWEEN_QUALITY_AND_LONG / 24)
  const minDaysBetweenQualities = Math.ceil(GENERATION_CONFIG.MIN_HOURS_BETWEEN_QUALITY / 24)

  if (includeQuality && used.length < daysAvailable) {
    const qualKm = Math.max(roundDistance(qualKmPrimary), minDist.quality)
    // CoachingPrinciples §36 — alternate taper category by index so consecutive
    // taper weeks vary their stimulus. Even idx → threshold (default), odd idx
    // → race_specific (sharpener). Race week itself has no quality (§26).
    const isTimeTarget = input.goal === 'time_target'
    // CAT-ROW-ELIGIBILITY-01 — the pace anchors THIS runner actually has, computed
    // once per week and handed to every row-picking path below. Built from the
    // single owner of anchor pricing (`resolveAnchorPace`) so the gate and the
    // sizing can never disagree about whether a pace exists — a checker that
    // reads a different source from the producer is this repo's own recorded
    // silent-failure class.
    const resolvableAnchors: ReadonlySet<string> = new Set(
      PACE_ANCHORS.filter(a => resolveAnchorPace(a, pace, goalPaceMins) != null),
    )

    // §120 Amendment 2 — a withheld goal leaves no race_specific row to prefer; selecting as a finish-goal plan avoids
    // a fall-through on every peak slot.
    let preferredCategory = preferredQualityCategory(
      phase, distKey, isTimeTarget && !pace.goalWithheld, buildRotationIndex, vo2MustOpenBuild, peakRotationIndex,
      peakWeeksTotal, vo2BuildSlotIndex, intensityReentryActive)
    let taperForceSharpener = false
    // CD-2 / §36 — goal-pace sharpening in the taper is a time-target tool; a
    // finish-goal taper stays on threshold (§80). Without the goal-gate, a
    // finish runner's odd taper weeks were named "Goal-pace sharpener" over
    // generic threshold pace (§19 violation).
    // §120 Amendment 2 — past the reachability line the sharpener is goal-paced work the plan does not prescribe, so the
    // taper is a finish-goal taper (§80: threshold, rotated). Forcing `race_specific` here with every goal row withheld
    // fell back to the SAME threshold row each odd week: INV-PLAN-TAPER-VARIETY +348 on the cohort sample.
    if (phase === 'taper' && isTimeTarget && !pace.goalWithheld) {
      const taperPhase2 = phases.find(p => p.name === 'taper')!
      const taperIdx2 = weekN - taperPhase2.start_week

      // SC-04 (2026-08-20) — alternation needs at least two sessions to
      // alternate between. A 5K/10K taper is ~10 days: two weeks, one of which
      // is race week (no quality, §26). That leaves exactly ONE quality session,
      // at index 0 — even — which the alternation gives to threshold. The plan
      // then carries NO race-specific taper work at all, against §5's ladder
      // (taper = 70% specific) and §22.
      //
      // It didn't show before SC-04 only because no threshold row was eligible
      // for 5K/10K, so the selector's silent fallback handed the slot to the
      // sharpener anyway. Making threshold reachable removed the accident and
      // exposed the rule underneath. Restores documented intent — not a new
      // coaching decision, and deliberately scoped so multi-week tapers keep
      // their existing parity untouched.
      const taperQualityWeeks = (totalWeeks - 1) - taperPhase2.start_week + 1
      const soleTaperQualityWeek = taperQualityWeeks <= 1

      if (soleTaperQualityWeek || taperIdx2 % 2 === 1) {
        preferredCategory = 'race_specific'
        taperForceSharpener = true
      }
    }

    // §18 Am.2 — the preference lists assume a weekend long run, so a day too close to
    // the long run is excluded HERE rather than chosen and then dropped by the spacing
    // check below (which removed the week's only quality when the long run sat on a
    // weekday: with a Thursday long run, Wednesday was picked and rejected).
    const tooCloseToLong = DAY_ORDER.filter(d => dayGap(d, longDay) < minDaysBetweenQualLong)
    let qualDay = firstAvailableDay(['wed', 'thu', 'tue'], blocked, [...used.filter(d => dayGap(d, 'wed') < 2), ...tooCloseToLong])
      ?? firstAvailableDay(['wed', 'thu', 'tue', 'mon', 'fri'], blocked, [...used, ...tooCloseToLong])

    // UX-WIZARD-01 Stage B — DAY-IDENTITY-AWARE PLACEMENT. With per-day budgets,
    // the structured session belongs on the weekday with the most room, so it
    // lands where its budget holds it instead of overrunning a tight day (the
    // §81 exemption then rarely needs to fire). Gated on `day_budgets`, so a
    // plan without them keeps the selection above exactly (verify:parity
    // IDENTICAL). Only swaps to a day that is itself eligible — unblocked,
    // unused, and correctly spaced from the long run (§6/§8/§18) — so it can
    // never place quality adjacent to the long run or drop it.
    if (input.day_budgets && qualDay) {
      // WEEKDAY-BUDGET-BYPASSERS-01: the day's cap from its one owner. ⚠️ A weekend day falls back to
      // `max_weekday_mins` here, exactly as the hand-rolled read did; Infinity only when no cap is set.
      const budgetOf = (d: Day) => weekdayBudgetFor(input, d)?.cap ?? Infinity
      const PREF: Day[] = ['wed', 'thu', 'tue', 'mon', 'fri']
      const eligible = PREF.filter(d =>
        !blocked.has(d) && !used.includes(d) && dayGap(d, longDay) >= minDaysBetweenQualLong)
      // Most room first; ties keep the deterministic preference order.
      eligible.sort((a, b) => (budgetOf(b) - budgetOf(a)) || (PREF.indexOf(a) - PREF.indexOf(b)))
      if (eligible.length > 0 && budgetOf(eligible[0]) > budgetOf(qualDay)) qualDay = eligible[0]
    }

    // CoachingPrinciples §21 — knee/ITB/Achilles/shin/calf/plantar history
    // excludes hill sessions. §21's peak reintroduction is gated on "a successful
    // symptom-free build" that is NOT YET WIRED, so until it is, the exclusion
    // holds in EVERY phase — not just base/build. The old phase scope left peak
    // ungated; it stayed safe only because the stateless selector never happened
    // to pick hill_reps in peak, which the least-used rotation (CAT-ULTRA-THIN-01)
    // no longer guarantees. Restores documented §21 intent.
    // §21 — one owner for this predicate (see `neuromuscular.ts`). It was
    // written out here, again in `invariants.ts`, and a third copy was about to
    // be added for §28 Am.1's hill strides — which is how the hill-stride
    // defect reached production.
    const excludeHillSessions = hasHillRestrictingInjury(input.injury_history)

    // CoachingPrinciples §22 — race-specific exposure for time-targeted goals.
    // From the half-week onwards (inclusive — R2/H-02), prescribe quality at
    // goal pace and rename to "{distKey}-pace intervals". VO2max sessions are
    // exempt — true I-pace physiology is preserved at the top of peak.
    const isSecondHalf = weekN >= Math.ceil(totalWeeks / 2)
    const goalPaceWeek = !!goalPace && !pace.goalWithheld
      && input.goal === 'time_target'
      && isSecondHalf
      && (phase === 'build' || phase === 'peak')
    // §22 Amendment 3 (GOALPACE-5K-01, Coaching Board 2026-10-23) — on a goal-paced week, 5K plans
    // at every level and 10K BEGINNERS take rep-shaped work. The override is shape-blind: it prices
    // whatever row was picked at goal pace, so a continuous tempo became 20-21 minutes continuous at
    // 5K goal pace (a time trial, weekly). VO2max rows are exempt from the override and already reps.
    const goalPaceRepsOnly = goalPaceWeek
      && (distKey === '5K' || (distKey === '10K' && intensityFitness === 'beginner'))
    // The rep-only pool is offered FIRST rather than swapped in afterwards: the selector records each
    // pick in `rowUsage`, `rowLast` and §53's `poolSizes`, so a discarded first pick would skew the
    // rotation and the pigeonhole arm. Falls back to the full pool only if no rep row is eligible.
    // Only rep rows that CAN carry goal pace: `makeQualitySession` refuses the override on a mixed-anchor
    // (§85) or CV-anchored row, so offering one here lost the week's race-pace work (measured: 18 sweep
    // plans fell to 0% race-pace share). VO2max rows stay: they are exempt from §22 by design.
    // `goal_week_only` rows (the beginner reps) are offered only on a goal-paced week or in the taper.
    const weekCatalogue = (goalPaceWeek || phase === 'taper') ? catalogue : catalogue.filter(r => !r.goal_week_only)
    const repCatalogue = weekCatalogue.filter(r => isRepStructured(r)
      && (r.category === 'vo2max' || (!hasMixedWorkAnchors(r) && !hasCvAnchoredWork(r))))
    const qualityPool = (eligibleIn: SessionCatalogueRow[]) => goalPaceRepsOnly
      && eligibleIn.some(r => isRepStructured(r) && r.phase_eligibility.includes(phase)
        && r.distance_eligibility.includes(distKey) && rowFitsLevel(r, intensityFitness)
        && (tier !== 'free' || r.is_free_tier) && requiredPaceAnchors(r).every(a => resolvableAnchors.has(a)))
      ? repCatalogue : weekCatalogue

    // §81 Am. 4 (WEEKDAY-OVERRUN-BOUND-01): a capped weekday pick past §81's tolerance is re-selected within its
    // category; see `weekdayCapPick.ts`. Sized without the cue context, the only state the sizer writes.
    const sizer = (day: Day, distKm: number, floorKm: number) => (r: SessionCatalogueRow) => {
      try {
        return makeQuality({
          weekN, day, distKm, metric, zones, pace, qualityFloorKm: floorKm, catalogueRow: r, phase,
          fitness: intensityFitness, isDeload, goalPace, goalPaceWeek, distLabel: distKey,
          raceDistanceKm: input.race_distance_km,
        }).duration_mins ?? Infinity
      } catch { return Infinity }
    }
    const pickWithinCap = (a: Parameters<typeof selectCatalogueSession>[0], day: Day, distKm: number, floorKm: number,
      avoidId?: string) => pickWithinWeekdayCap(a, day, input, sizer(day, distKm, floorKm), undefined, avoidId)

    if (qualDay && dayGap(qualDay, longDay) >= minDaysBetweenQualLong) {
      // Taper alternation: prefer goal_pace_sharpener directly on odd taper
      // indices so the selector's deterministic mod doesn't accidentally
      // re-pick the threshold row (CoachingPrinciples §36).
      let cat1: SessionCatalogueRow | null
      if (taperForceSharpener) {
        // SC-05 / CD-18 — MOST SPECIFIC ROW WINS. `goal_pace_sharpener` is the
        // all-distance generic; where a distance actually has its own race-pace
        // session eligible in taper (10K, via tenk_pace_intervals), that is the
        // more specific prescription and should be preferred. Ranking by the
        // size of `distance_eligibility` rather than by id keeps this true for
        // any future distance-specific row without another special case.
        const taperRaceRows = catalogue
          .filter(r => r.category === 'race_specific'
            && r.phase_eligibility.includes('taper')
            && r.distance_eligibility.includes(distKey)
            && (tier !== 'free' || r.is_free_tier)
            // CAT-ROW-ELIGIBILITY-01 — this path picks a row DIRECTLY rather than
            // through selectCatalogueSession, so it needs the anchor gate applied
            // explicitly or it re-opens the hole one line below the fix.
            && requiredPaceAnchors(r).every(a => resolvableAnchors.has(a)))
          .sort((a, b) => a.distance_eligibility.length - b.distance_eligibility.length)
        // GOALPACE-5K-01 — this path skipped the fitness test, so a 5K/10K beginner reached the
        // intermediate-only `goal_pace_sharpener`. A row that FITS the runner wins; only where the catalogue
        // has none at this distance (HM and above for a beginner, measured) does the old pick stand, so a
        // beginner there keeps goal-pace work in the taper rather than repeating a tempo (§36). That gap is
        // filed for the board (BEGINNER-TAPER-RACE-ROW-01); INV-PLAN-CATALOGUE-ELIGIBLE derives the same
        // condition from the catalogue and allows exactly it.
        const fittingTaperRows = taperRaceRows.filter(r => rowFitsLevel(r, intensityFitness))
        const raceSpecificTaperRows = fittingTaperRows.length > 0 ? fittingTaperRows : taperRaceRows

        // §53 reads `quality_pool_sizes` per pick; this direct pick recorded none, so a one-row
        // taper pool looked like free choice (GOALPACE-5K-01: the beginner reps row's 4th use).
        if (raceSpecificTaperRows.length > 0) poolSink?.push(raceSpecificTaperRows.length)
        // §81 Am. 4 here too: on a capped weekday, the most specific row that fits.
        cat1 = firstWithinWeekdayCap(raceSpecificTaperRows, qualDay, input, sizer(qualDay, qualKm, minDist.quality)) ?? pickWithinCap({
          catalogue, phase, distanceKey: distKey, fitness: intensityFitness, tier, weekN, slotIndex: 0, preferredCategory,
          weeklyKm, excludeHillSessions, excludeHighTissueStress, rowUsage, rowLast, poolSizes: poolSink, recentThresholdEligible, hillWithheldSink,
          resolvableAnchors,
        }, qualDay, qualKm, minDist.quality)
      } else {
        cat1 = pickWithinCap({
          catalogue: qualityPool(catalogue), phase, distanceKey: distKey, fitness: intensityFitness, tier, weekN, slotIndex: 0, preferredCategory,
          weeklyKm, excludeHillSessions, excludeHighTissueStress, rowUsage, rowLast, poolSizes: poolSink, recentThresholdEligible, hillWithheldSink,
          resolvableAnchors,
        }, qualDay, qualKm, minDist.quality)
      }
      if (process.env.DEBUG_ROT) console.error(`      cat1 -> ${cat1?.id}:${cat1?.category} (pref=${preferredCategory})`)
      sessions[qualDay] = makeQuality({
        weekN, day: qualDay, distKm: qualKm, metric, zones, pace,
        qualityFloorKm: minDist.quality,
        catalogueRow: cat1, phase, fitness: intensityFitness, isDeload, goalPace,
        goalPaceWeek, distLabel: distKey, cueCtx, raceDistanceKm: input.race_distance_km,
      })
      used.push(qualDay)

      // Second quality (peak experienced or per TAPER_QUALITY_PER_WEEK if >1).
      //
      // §8 / CD-20 — the week must be long enough to carry it. Below
      // MIN_TRAINING_DAYS_FOR_SECOND_QUALITY the week cannot hold two quality
      // sessions without breaking §9's long-vs-easy ratio or losing ~8% of its
      // own volume out of the easy run. See the config comment for the
      // arithmetic. This is the rule the hardcoded candidate-day list below was
      // enforcing by accident.
      const weekCanCarrySecondQuality =
        daysAvailable >= GENERATION_CONFIG.MIN_TRAINING_DAYS_FOR_SECOND_QUALITY

      if (qualityCountInPeak > 1 && weekCanCarrySecondQuality && used.length < daysAvailable) {
        // SC-01 — two defects fixed here; the 48-hour spacing doctrine was fine.
        //
        // (1) 'fri' was never a candidate, though the FIRST quality session's
        //     fallback above considers all five weekdays. For the common shape
        //     — long run Sunday, first quality Wednesday — Friday is the ONLY
        //     day satisfying both gaps, so the session was dropped for a
        //     constraint that did not exist.
        // (2) The old code took the first FREE day and THEN tested spacing, so
        //     a failing candidate ended the search instead of advancing. Even
        //     within ['tue','thu','mon'] only the first free day was ever really
        //     considered.
        //
        // Spacing now filters the candidates and the first survivor wins;
        // preference order is otherwise unchanged.
        const qual2Day = firstAvailableDay(
          (['tue', 'thu', 'mon', 'fri', 'wed'] as Day[]).filter(d =>
            dayGap(d, longDay) >= minDaysBetweenQualLong
            && dayGap(d, qualDay) >= minDaysBetweenQualities
          ),
          blocked, used,
        )
        if (qual2Day) {
          // Second slot prefers a different category for variety: vo2max if first was threshold and vice versa.
          //
          // §93 — the map must be EXHAUSTIVE, and it was not. The final
          // `: preferredCategory` fallback returned the primary's own category
          // unchanged for `race_specific` / `ultra_specific`, so a week whose
          // primary was race-pace filled BOTH slots from the same category —
          // and, since 10K owns exactly one `race_specific` row
          // (`tenk_pace_intervals`), with the literally identical session twice
          // in one week. Latent while only HM reached a race-specific primary;
          // live the moment §93 gave 10K peak one. A race-pace primary pairs
          // with threshold: pairing it with a second specific session is both
          // duplicative and more goal-pace intensity than one week should carry.
          const altCategory: CatalogueCategory = preferredCategory === 'threshold' ? 'vo2max'
            : preferredCategory === 'vo2max' ? 'threshold'
            : preferredCategory === 'race_specific' ? 'threshold'
            : preferredCategory === 'ultra_specific' ? 'threshold'
            : preferredCategory
          // §79 (2026-09-02, Coaching Board) — select on the INTENSITY level, as
          // the primary slot above already does. This slot read the STRUCTURAL
          // level, and the catalogue filters rows by
          // `FITNESS_RANK[row.fitness_level_min] <= userRank`: 0 of 14 quality
          // rows are eligible at `beginner`, so a returning runner (structural
          // beginner, intensity intermediate) could never fill their second
          // quality slot — measured at 0 of 6 build/peak weeks — despite
          // QUALITY_SESSIONS_PER_WEEK_MAX allowing 2. The allowance and the
          // catalogue filter disagreed; the allowance is right.
          const secondaryFraction = GENERATION_CONFIG.SECONDARY_QUALITY_PCT_OF_PRIMARY / 100
          const qual2Km = Math.max(roundDistance(qualKmPerSession * secondaryFraction), minDist.secondary_quality)
          const cat2 = pickWithinCap({
            catalogue: qualityPool(catalogue), phase, distanceKey: distKey, fitness: intensityFitness, tier, weekN, slotIndex: 1, preferredCategory: altCategory,
            weeklyKm, excludeHillSessions, excludeHighTissueStress, rowUsage, rowLast, poolSizes: poolSink, recentThresholdEligible, hillWithheldSink,
            resolvableAnchors,
          }, qual2Day, qual2Km, minDist.secondary_quality, cat1?.id)
          // SC-10 — size the second (softer) slot off the UNCAPPED base, never the
          // vo2max-capped primary, so a capped primary doesn't shrink a threshold
          // second session.
          sessions[qual2Day] = makeQuality({
            weekN, day: qual2Day,
            distKm: qual2Km,
            qualityFloorKm: minDist.secondary_quality,
            metric, zones, pace,
            catalogueRow: cat2, phase, fitness: intensityFitness, isDeload, goalPace,
            goalPaceWeek, distLabel: distKey, cueCtx, raceDistanceKm: input.race_distance_km,
          })
          used.push(qual2Day)
        }
      }
    }
  }
}
