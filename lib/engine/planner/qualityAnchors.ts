// FREE - infrastructure. ADR-027 B4u (ADR027-B4U-QUALITY-PLACE): the three row-anchor predicates,
// moved out of `ruleEngine.ts` so the quality seam beside this file can reach them.
//
// WHY THEY MOVED AT ALL, since a move that is not needed is a move that should not happen.
// `qualityPlace.ts` is the last real seam out of `buildWeekSessions`, and all three of these are
// read INSIDE it: `resolveAnchorPace` builds CAT-ROW-ELIGIBILITY-01's resolvable-anchor gate, and
// the other two filter §22 Am. 3's rep-only pool. The alternative was three callbacks threaded
// through the seam's parameter list, which is what `vo2Onset.ts` does for `makeQualitySession` and
// is right THERE (pace and zone CONSTRUCTION is not that module's business) and wrong here: these
// are pure predicates over a catalogue row and a `PaceGuide`, with no engine state behind them.
//
// NOT A SECOND COPY. `ruleEngine.ts` imports them back, so there is exactly one body of each. The
// bodies are byte-identical to `e09307fe`; `export` is the only edit.
//
// ⚠️ ITS REMAINING CALL SITES ARE 5 / 1 / 1, AND THIS HEADER FIRST SAID 13 / 4 / 2. Those were raw
// `grep` occurrences - the import line and comment mentions included - published as call sites, and
// code review re-derived them. Comment-free: `resolveAnchorPace` 5, `hasMixedWorkAnchors` 1,
// `hasCvAnchoredWork` 1.
//
// ⚠️ `invariants.ts` CARRIES ITS OWN `hasMixedWorkAnchors` AND `hasCvAnchoredWork`, DELIBERATELY,
// AND THIS FILE MUST NOT BE WIRED INTO IT. Both are labelled in that file as duplicated on purpose:
// a checker that shares the producer's predicate cannot catch the producer being wrong. That is the
// one duplication in this area which is an argued decision rather than drift (DELOAD-OWNER-01's
// own exemption, same reasoning).
//
// WHAT THIS MOVE DOES NOT PROVE: nothing about the seam's own argument binding. These are three
// functions whose call sites are unchanged, so `tsc` plus the existing suites are the whole claim.
// The seam's equivalence run stands behind the part that could actually have broken.

import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import { isV2Structure, StructureV2Schema, type PaceAnchor } from '@/lib/plan/sessionStructureV2'
import type { PaceGuide } from '@/lib/plan/paceBands'
import type { SessionCatalogueRow } from '@/lib/plan/sessionCatalogueData'

export function resolveAnchorPace(
  anchor: PaceAnchor, pace: PaceGuide, goalPaceMinPerKm: number | null,
): number | null {
  switch (anchor) {
    case 'E':    return pace.minPerKmEasy
    case 'T':    return pace.minPerKmQuality
    case 'CV':   return pace.minPerKmCV
    case 'I':    return pace.minPerKmInterval
    // §120 Amendment 2 — past the reachability line the goal is not a pace this plan prescribes.
    case 'goal': return pace.goalWithheld ? null : goalPaceMinPerKm
    // §24b — null for a structurally-beginner runner, who is prescribed no pace
    // segments. That is a legitimate "this runner has no such pace", not a gap:
    // the selector's anchor gate keeps rows needing them out of their pool.
    case 'M':    return pace.minPerKmMarathon
    case 'HM': {
      // Finish goal, or a plan that is not a half: unchanged — the runner's
      // current half-marathon pace, as it has always been.
      if (goalPaceMinPerKm == null) return pace.minPerKmHM
      // §120 Amendment 1 — bounded. Past CV this stops being race rehearsal and
      // becomes threshold-or-harder work at a volume authored for race pace.
      // Withheld rather than capped: a session named "HM-pace reps" run at a
      // pace that is NOT the runner's HM goal is the header defect this whole
      // item exists to fix, and renaming it honestly stops it being
      // race-specific, which is withholding with extra steps.
      //
      // §120 Amendment 2 (2026-10-27) — for a BENCHMARKED runner the bound is the one reachability line for every
      // distance (`goalPaceReach`, carried as `pace.goalWithheld`): CV sits a fixed +5.1% of HM race pace, and on 2,832
      // benchmarked HM time-target inputs the two disagreed on 0.
      if (pace.goalWithheld) return null
      // 🔴 THE CV COMPARISON STAYS FOR A RUNNER WITH NO BENCHMARK, and the first cut of Am. 2 removed it. §120 Am. 1 also
      // withheld the row for unbenchmarked runners, against their fitness-level (`buildFallbackPace`) CV, and the new
      // line deliberately does not gate an estimate (chair, binding: unbenchmarked plans unchanged). Removing this
      // gave 125 of 5,925 sampled unbenchmarked HM plans goal-pace reps back. The gate measured before the swap
      // counted benchmarked inputs only, which is why it did not see them.
      if (pace.source === 'fitness_level' && pace.minPerKmCV != null) {
        const cvFloor = pace.minPerKmCV * (1 - GENERATION_CONFIG.RACE_PACE_ANCHOR_MAX_OVER_CV_PCT / 100)
        if (goalPaceMinPerKm < cvFloor) return null
      }
      // §120 — "HM pace" on a time-target plan means the pace of the race the
      // runner is training for, as `T` has since 2026-09-03 and as the sibling
      // `mp_blocks` / `tenk_pace_intervals` rows are already anchored `goal`.
      return goalPaceMinPerKm
    }
    default:     return null   // R/race_5K/race_3K: no numeric pace resolved here today
  }
}

/**
 * §85 — does this row's rep run at MORE THAN ONE work pace?
 *
 * True only for over-unders today. Two consequences follow, and both are the
 * difference between a coherent session and a broken one:
 *
 *  1. The displayed pace band must be the rep's time-weighted MEAN, not the
 *     category's single band. A header reading plain T on a session half of
 *     whose work is above T understates it, and `INV-PLAN-OVER-UNDER-MEAN-NEAR-
 *     THRESHOLD` fails it — which is how this gap was found, after the ruling
 *     had already assumed the mean was displayed.
 *  2. It must be EXCLUDED from §22's goal-pace-week override. That override
 *     rewrites T-anchored work to goal pace; applied here it rewrites one half
 *     of an alternation and leaves the other, so the "over" can land SLOWER
 *     than the "under". The session is defined by the RELATIONSHIP between its
 *     two paces — substituting one is not a re-pacing, it is a different
 *     session wearing the name. Same reasoning that excluded effort-governed
 *     rows from `useGoalPace` (§40b veto, earlier the same day).
 */
export function hasMixedWorkAnchors(row: SessionCatalogueRow | null | undefined): boolean {
  if (!row || !isV2Structure(row.main_set_structure)) return false
  const parsed = StructureV2Schema.safeParse(row.main_set_structure)
  if (!parsed.success) return false
  const anchors = new Set(
    parsed.data.blocks.flatMap(b => b.steps)
      .filter(st => st.role === 'work' && st.target.kind === 'pace')
      .map(st => (st.target as { anchor: string }).anchor)
      // EASY-ANCHORED WORK IS A RAMP, NOT A SECOND WORK PACE. Without this,
      // `progressive_tempo` counts as mixed — its first third is authored
      // `work @ E` — and a first pass duly excluded it from §22's goal-pace
      // override, breaking INV-PLAN-RACE-SPECIFIC-EXPOSURE across 74 tests.
      // The property that matters is two distinct WORKING intensities, which
      // is what an alternation has and a progression does not.
      .filter(a => a !== 'E'),
  )
  return anchors.size > 1
}

/**
 * §85 Amendment (RACE-ANCHOR-CV-OVERRIDE-01) — IS EVERY WORKING STEP ANCHORED AT CV?
 *
 * The FIFTH exemption from §22's goal-pace override, on the identical reasoning as
 * the four that exist (VO2max, effort-governed §40b, mixed-anchor §85,
 * §5-displaced): a row authored at CV is authored at CV *because CV is the point*.
 * §22 repainting it at goal pace produces a session whose header says one pace and
 * whose work step means another, which is the §19 label-integrity defect
 * `INV-PLAN-HEADER-PACE-MATCHES-WORK` exists to catch — it fired **3,232** times,
 * every one a CV row.
 *
 * ⚠️ BOTH HALVES OR NEITHER. The previous attempt removed the override and left the
 * per-week check, which then correctly went red on 100 tests. All four ratified
 * exemptions do both, and so does this one.
 *
 * ⚠️ Mirrors `hasMixedWorkAnchors` deliberately, including its `'E'` filter: an
 * easy-anchored step is a RAMP, not a second working pace, and excluding
 * `progressive_tempo` on that basis once broke §22 across 74 tests.
 */
export function hasCvAnchoredWork(row: SessionCatalogueRow | null | undefined): boolean {
  if (!row || !isV2Structure(row.main_set_structure)) return false
  const parsed = StructureV2Schema.safeParse(row.main_set_structure)
  if (!parsed.success) return false
  const anchors = new Set(
    parsed.data.blocks.flatMap(b => b.steps)
      .filter(st => st.role === 'work' && st.target.kind === 'pace')
      .map(st => (st.target as { anchor: string }).anchor)
      .filter(a => a !== 'E'),
  )
  // `Array.from`, not a spread — CLAUDE.md's documented gotcha, which I hit here.
  return anchors.size > 0 && Array.from(anchors).every(a => a === 'CV')
}
