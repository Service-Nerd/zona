// ADR-027 B4 (`ADR027-B4V-QUALITY-SESSION`, 2026-12-04): THE QUALITY-SESSION CONSTRUCTORS, moved out of
// `ruleEngine.ts` unchanged. `makeQualitySession` turns a catalogue row, a week and a runner's paces into the
// session a runner reads; the private helpers below it (rep plans, effort-governed and progressive tempo,
// fixed shapes, continuous threshold, the anchor band) exist only for it. A pure move: no line of logic changed,
// and `verify:parity` is the proof. ARCH-ENG-001: this module imports nothing from `ruleEngine.ts`.
import type { Session } from '@/types/plan'
import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import { raceDistanceDisplayName } from '@/lib/format'
import { type FitnessLevel } from '@/lib/plan/fitnessAssessment'
import { type ZoneTargets } from '@/lib/plan/zones'
import { isEffortGovernedRow } from '@/lib/plan/hrBand'
import { zoneStringFromZoneKeys } from '@/lib/coaching/zoneRules'
import { bandForAnchors, anchorsForQualityPrescription, type BandRunner } from '@/lib/plan/anchorBand'
import { classifyStimulus } from '@/lib/plan/sessionRole'
import { isV2Structure, StructureV2Schema, goalPaceShapeWord, type PaceAnchor, workAnchorOf } from '@/lib/plan/sessionStructureV2'
import { durationForMainSet, segmentPricedDistance, meetsQualityFloor } from '@/lib/plan/sessionFormat'
import { resolveMainSet, type PaceAnchorMap } from '@/lib/plan/resolveMainSet'
import { V1_SESSION_CATALOGUE, requiredPaceAnchors, type SessionCatalogueRow } from '@/lib/plan/sessionCatalogueData'
import { resolveAnchorPace, hasMixedWorkAnchors, hasCvAnchoredWork } from '@/lib/engine/planner/qualityAnchors'
import { paceBandStr } from '@/lib/plan/paceBands'
import type { PaceGuide } from '@/lib/plan/paceBands'
import { qualityHeaderPace } from '@/lib/plan/qualityHeaderPace'
import { roundDistance, dur } from '@/lib/plan/sessionDistance'
import { paceStrToMins } from '@/lib/engine/planner/paceString'
import { fitnessAnchorMap } from '@/lib/plan/fitnessAnchorMap'
import type { Day } from '@/lib/plan/days'

/**
 * §83 Amendment (GOALPACE-5K-01) — the zone and HR of race-paced work follow where its PACE sits in this runner's ladder:
 * closer to interval than to threshold pace is interval effort. One owner for generation and for a recalibration that
 * re-prices race-paced work (RECAL-GOAL-REACH-DECLINE-01), so the two cannot disagree about the line.
 */
export function racePacedZone(minPerKm: number, pace: PaceGuide, zones: ZoneTargets): { zone: string | undefined; hr: string | undefined } {
  const intervalEffort = minPerKm < (pace.minPerKmQuality + pace.minPerKmInterval) / 2
  return intervalEffort ? { zone: zones.intervalsZone, hr: zones.intervalsHR } : { zone: zones.qualityZone, hr: zones.qualityHR }
}
import type { GeneratorPhase } from '@/types/plan'
type PhaseType = GeneratorPhase
/**
 * ADR-026 — the three inputs `anchorHrBand` derives from, read off the two owners that hold
 * them. Named so a call site cannot supply two of three and silently get `null`: `PaceGuide.vdot`
 * is the DISCOUNTED anchor VDOT (§10), which is the same number the pace was built from, and
 * `ZoneTargets.restingHr` is `null` on the %MaxHR branch — which is exactly when no band exists.
 */
function runnerBand(zones: ZoneTargets, pace: PaceGuide): BandRunner {
  // §84 Am. 3: a level-table guide carries the VDOT its own T pace implies; the HR band reads it, the pace never does.
  return { maxHr: zones.maxHr, restingHr: zones.restingHr, vdot: pace.vdot ?? pace.vdotEstimate ?? null }
}

// Catalogue-aware quality session builder. Uses catalogue row's name and voice
// notes when available; falls back to a Phase-appropriate inline label.
// CoachingPrinciples §1 / Q2 (Coaching Board 2026-08-18, "learn the cue, refuse
// the method") — controlled-threshold execution cue. One sentence, dry, echoes
// BRAND.voiceAnchor "Hold the zone". Placed on the FIRST genuine threshold session
// of the plan only (taught once, then trusted — repetition turns it to wallpaper).
/**
 * §115 — fuelling PRACTICE, not a nutrition prescription (Sims; ADR-011 has no
 * dietary data and individualised nutrition advice is out of scope). Names the
 * rehearsal, not the quantity.
 */
const CONTROLLED_THRESHOLD_CUE = 'Controlled effort: if you can’t say a short sentence, you’ve drifted into the grey zone.'

// Coaching Board 2026-09-03 — resolve a v2 pace anchor to a numeric min/km for
// SIZING purposes (distinct from resolveMainSet's anchor→STRING resolution
// for display, lib/plan/resolveMainSet.ts, which this does not replace).
// `goalPaceMinPerKm` is null whenever the runner has no goal pace (a finish
// plan, or no target_time) — the anchor is then unresolvable, same "absent
// anchors are legitimate" posture as resolveMainSet's own docstring.
/**
 * §120 (+ Amendment 1) — the HM anchor on a time-target HALF plan.
 *
 * ⚠️ THE `HM` ARM READS `goalPaceMinPerKm`, WHICH IS THE PLAN'S GOAL PACE FOR
 * WHATEVER DISTANCE THE PLAN IS. That is the runner's half-marathon goal only
 * because every row carrying an `HM` work anchor is `distance_eligibility:
 * ['HM']` — one row, `hm_pace_intervals`. Left as a comment that would be true
 * today and false the first time a marathon row wanted an HM-paced step, so it
 * is a CHECK instead: `INV-CAT-HM-ANCHOR-IS-HM-ONLY`. Do not delete it and rely
 * on the sentence above.
 *
 * Returning `null` is how §120's bound is enforced, and it needs no second gate:
 * `resolvableAnchors` is built from this function, so an unresolvable anchor
 * already makes every row needing it ineligible (CAT-ROW-ELIGIBILITY-01). One
 * owner prices the anchor and the same owner withholds it.
 */
/**
 * §120 Amendment 1 — DID THE HM ANCHOR GET WITHHELD FOR THIS RUNNER?
 *
 * The amendment is ratified and its cost was declared at the sitting: *"30.0% of
 * grid sessions lose the row, and it is never a plan's only non-VO2max quality
 * (0 of 4,320)."* Past CV an "HM-pace" rep is threshold-or-harder work wearing a
 * race-pace label, so the row is **not offered at all** and the slot falls
 * through the selector to other work.
 *
 * 🔴 WHY THIS PREDICATE EXISTS: THE WITHHOLDING LEFT NO TRACE. Nothing in the
 * plan recorded that it happened, so no checker could tell a correctly-withheld
 * row from a peak preference that had quietly died — and
 * `INV-PLAN-PEAK-RACE-SPECIFIC-REACHED` had to park **20.1% of eligible plans**
 * (576 of 2,865, every one HM) as undiagnosed debt because of it. Measured
 * 2026-10-06: the entire set is runners whose goal pace is faster than their CV,
 * e.g. a 1:55 half (5:27/km) off a 27:30 5K (5:30/km).
 *
 * ⚠️ IT CALLS THE OWNER AND DOES NOT RESTATE THE RULE. `resolveAnchorPace` prices
 * the anchor and withholds it; this asks that same function whether it did. A
 * second copy of the CV comparison here is the `DELOAD-OWNER-01` fault, and this
 * file's own comment three lines up says *"one owner prices the anchor and the
 * same owner withholds it"*.
 *
 * Returns false when there is no goal pace at all — a finish-goal plan never had
 * an HM goal anchor to withhold, which is a different state from withholding one.
 */
export function hmGoalAnchorWithheld(
  pace: PaceGuide, goalPaceMinPerKm: number | null,
): boolean {
  if (goalPaceMinPerKm == null) return false
  return resolveAnchorPace('HM', pace, goalPaceMinPerKm) == null
}


// SC-08 vo2max, generalised 2026-09-03 — per-rep minutes of a v2 step,
// resolved against this runner's pace for distance reps (via the step's own
// anchor, not always I-pace), read directly for duration reps.
function v2StepMinutes(
  step: { length: { kind: string; secs?: number; m?: number }; target: { kind: string; anchor?: string } },
  pace: PaceGuide,
  goalPaceMinPerKm: number | null,
  // Coaching Board 2026-09-03 — resolve against THIS anchor instead of the
  // step's own, when set. Lets a caller size a T-anchored work step at goal
  // pace for a goal-paced session (useGoalPace) without mutating the row's
  // authored step, which stays 'T' for every OTHER week that draws it.
  anchorOverride?: PaceAnchor,
): number {
  const len = step.length
  if (len.kind === 'duration' && typeof len.secs === 'number') return len.secs / 60
  if (len.kind === 'distance' && typeof len.m === 'number') {
    const anchor = anchorOverride ?? (step.target.kind === 'pace' ? (step.target.anchor as PaceAnchor) : undefined)
    const minPerKm = anchor ? resolveAnchorPace(anchor, pace, goalPaceMinPerKm) : null
    return minPerKm != null ? (len.m / 1000) * minPerKm : 0
  }
  return 0
}

// SC-08 vo2max (Coaching Board 2026-08-21), generalised to threshold/race-pace
// rows (Coaching Board 2026-09-03) — the rep COUNT for a v2 paced-rep row. The
// dose is a fixed band by fitness × phase (NOT weekly volume — the SC-10 error
// the board refused to re-import), bounded per-category [*_WORK_MIN_MINS,
// *_WORK_MAX_MINS] of WORK. Rep length is the stimulus identity and stays
// fixed; the count is the dose. Returns null for anything that is not a PACED
// rep block in an eligible category (effort-governed hills, continuous shapes
// like progressive_tempo, v1 rows) — those keep their existing sizing.
// `mainMins` is the structure's own main-set length (work + recovery), used to
// make the session STRUCTURE-DRIVEN. `workPaceMinPerKm` is exposed so the
// caller's distance estimate uses the SAME pace this function sized against,
// rather than hardcoding I-pace for every category (the bug this generalises
// away — a threshold session's estimated distance was inflated by using
// VO2max pace to convert its minutes).


function pacedRepPlan(
  row: SessionCatalogueRow | null,
  fitness: FitnessLevel,
  phase: PhaseType,
  pace: PaceGuide,
  goalPaceMinPerKm: number | null,
  // S9-SECONDARY-FLOOR-PRECEDENCE-01 — this SLOT's §9 floor, from `sessionFloorsFor`.
  // Required, not defaulted: the dangerous value is the primary's 5 km on a secondary
  // slot, which is the defect this parameter exists to remove.
  qualityFloorKm: number,
  // Coaching Board 2026-09-03 — true when this SESSION (not the row
  // intrinsically) is being prescribed at goal pace, per §22's existing
  // goal-pace-week override (see useGoalPace at the call site). A threshold
  // row's work step is authored at the 'T' anchor because that is what the
  // row means on an ordinary week; sizing it at T-pace while the runner is
  // being told "goal pace" on the label produces a session whose own rep
  // structure disagrees with its headline. race_specific rows (already
  // anchored 'goal' intrinsically) don't need this — callers should pass
  // false for them.
  substituteThresholdWithGoal = false,
  // TENK-SIM-ONE-REP-01 (§19 Am.2) — the race distance, for the race-specific rep floor's race-share cap. Absent =
  // no floor (a caller that cannot say how long the race is gets today's sizing, never a guessed one).
  raceDistanceKm: number | null = null,
): { reps: number; mainMins: number; workPaceMinPerKm: number } | null {
  if (!row || !isV2Structure(row.main_set_structure)) return null
  const cfg = GENERATION_CONFIG
  // §85 — a row may price its own work band (Sims's amendment, CB-CAT-01). The
  // override is consulted FIRST and by row id; absence falls through to the
  // category band, so the default remains the rule.
  const override = cfg.SESSION_WORK_OVERRIDE_MINS[row.id]
  const band = override
    ? { min: override.min, max: override.max, target: override.target }
    : row.category === 'vo2max'
      ? { min: cfg.VO2MAX_WORK_MIN_MINS, max: cfg.VO2MAX_WORK_MAX_MINS, target: cfg.VO2MAX_WORK_TARGET_MINS }
      : (row.category === 'threshold' || row.category === 'race_specific')
        ? { min: cfg.THRESHOLD_WORK_MIN_MINS, max: cfg.THRESHOLD_WORK_MAX_MINS, target: cfg.THRESHOLD_WORK_TARGET_MINS }
        : null
  if (!band) return null
  const parsed = StructureV2Schema.safeParse(row.main_set_structure)
  if (!parsed.success || parsed.data.sizing.scaling !== 'reps') return null
  const block = parsed.data.blocks.find(b => typeof b.repeat === 'object' && b.repeat.param === 'reps')
  if (!block) return null
  // §85 (CB-CAT-01, 2026-09-04) — ALL work steps in the block, not just the first.
  //
  // Every reps-scaled row before over-unders had exactly one work step, so
  // `.find()` and "sum them" were the same number and the distinction never
  // surfaced. An over-under's rep is two work steps (over, then under) and no
  // recovery: reading only the first would size the session off half its own
  // rep — 3 minutes instead of 6 — and prescribe roughly double the reps.
  // Verified before changing: no existing reps-scaled row has more than one
  // work step, so this is a generalisation with zero behavioural delta for them.
  const workSteps = block.steps.filter(s => s.role === 'work')
  // Narrowed here rather than by a `.some()` guard above: the guard would not
  // carry the discriminant into the map, and casting past it would defeat the
  // exact check that keeps effort-governed rows out of this function (§40b).
  const pacedWork = workSteps.filter(
    (s): s is typeof s & { target: { kind: 'pace'; anchor: PaceAnchor } } => s.target.kind === 'pace',
  )
  if (workSteps.length === 0 || pacedWork.length !== workSteps.length) {
    return null  // effort-governed → not this path
  }
  const priced = pacedWork.map(s => {
    const anchor: PaceAnchor = substituteThresholdWithGoal && s.target.anchor === 'T'
      ? 'goal' : s.target.anchor
    return {
      mins: v2StepMinutes(s, pace, goalPaceMinPerKm, anchor),
      paceMinPerKm: resolveAnchorPace(anchor, pace, goalPaceMinPerKm),
    }
  })
  if (priced.some(p => p.paceMinPerKm == null || p.mins <= 0)) return null
  const workMins = priced.reduce((sum, p) => sum + p.mins, 0)
  // TIME-WEIGHTED MEAN pace, not the arithmetic mean of the bands. Total time
  // over total distance — the pace the runner actually averages across the rep.
  // For a single-work-step block this is exactly that step's pace, so nothing
  // moves for the rows that existed before. For an over-under it is what makes
  // the displayed band honest AND keeps a threshold-labelled session inside
  // INV-PLAN-LABEL-MATCHES-PACE's ±3% of T (§19) without amending the principle.
  const workDistanceKm = priced.reduce((sum, p) => sum + p.mins / p.paceMinPerKm!, 0)
  const workPaceMinPerKm = workDistanceKm > 0 ? workMins / workDistanceKm : null
  if (workMins <= 0 || workPaceMinPerKm == null) return null
  const recoveryMins = block.steps
    .filter(s => s.role === 'recovery')
    .reduce((sum, s) => sum + v2StepMinutes(s, pace, goalPaceMinPerKm), 0)
  const target = band.target[fitness]?.[phase] ?? band.min
  const floorReps = Math.max(1, Math.ceil(band.min / workMins))
  const ceilReps  = Math.max(floorReps, Math.floor(band.max / workMins))
  let reps = Math.max(floorReps, Math.min(ceilReps, Math.round(target / workMins)))
  // §52b/INPUT-FLOOR-01 floor protection — found migrating goal_pace_sharpener
  // (Coaching Board 2026-09-03): a very slow runner's MINIMUM rep count can
  // still convert to a session under MIN_SESSION_DISTANCE_KM.quality (5km) —
  // 2 x 1km reps at a 9:00/km goal pace produced 4.5km, even though the
  // WORK-MINUTE dose (the time-band this function protects) was satisfied.
  // The distance floor is the harder constraint (§52b's own reasoning: "the
  // day has to be sized for its worst case") — grow reps past the dose
  // ceiling rather than ship an under-floor session. D-21: a floor a valid
  // input can't satisfy is a defect in the code enforcing it, not an
  // acceptable session. Capped defensively — should never bind in practice.
  // §19 Amendment 2 (Coaching Board 2026-10-28, TENK-SIM-ONE-REP-01) — a race-specific REHEARSAL repeats. For a slow
  // 10K runner one 2 km rep at goal pace fills the dose band, so the race simulation was one rep. A rep-count floor of
  // REP_ROW_MIN_REPS, capped at RACE_SPECIFIC_MAX_RACE_SHARE of the race, past the band's ceiling by ruling: a
  // threshold-derived minutes band is the wrong yardstick for race-pace work, which is a share of the race. A floor,
  // so no session already at two reps moves. Only rows whose work is all distance can be priced against the race.
  if (row.category === 'race_specific' && reps < cfg.REP_ROW_MIN_REPS && raceDistanceKm != null && raceDistanceKm > 0) {
    const repKm = pacedWork.every(s => s.length.kind === 'distance')
      ? pacedWork.reduce((sum, s) => sum + (s.length.kind === 'distance' ? s.length.m : 0), 0) / 1000
      : null
    if (repKm != null && cfg.REP_ROW_MIN_REPS * repKm <= cfg.RACE_SPECIFIC_MAX_RACE_SHARE * raceDistanceKm + 1e-9) {
      reps = cfg.REP_ROW_MIN_REPS
    }
  }
  const minKm = qualityFloorKm
  // §8 Amendment (2026-09-04) — the floor check must price the session the SAME
  // way the session is priced. It divided total duration by WORK pace while the
  // caller now prices warm-up and cool-down at EASY pace, so it certified a
  // session as clearing 5 km that the caller then produced at 4.5 —
  // INV-PLAN-MIN-SESSION-SIZE, caught by `userDeclaredLevel.test.ts`. A floor
  // measured in different units from the thing it guards is not a floor.
  // §9 Amendment (S9-QUALITY-MINUTES-01, 2026-10-27) — the floor is ALSO met at QUALITY_FLOOR_MINS in total, so
  // growth stops there and the dose band governs: a slow runner's 2 x 1 km at 9:00/km is a real session at 35 min.
  while (!meetsQualityFloor(reps * (workMins + recoveryMins), workPaceMinPerKm, pace.minPerKmEasy, minKm)
         && reps < floorReps + 20) {
    reps++
  }
  return { reps, mainMins: reps * (workMins + recoveryMins), workPaceMinPerKm }
}

// Coaching Board 2026-09-03 — sizing for `progressive_tempo`'s v2 continuous
// shape. Not a reps structure (pacedRepPlan doesn't apply — nothing repeats),
// so this reads GENERATION_CONFIG.PROGRESSIVE_TEMPO_MAIN_MINS directly by
// fitness × phase and splits it into three equal sequential thirds (easy →
// transition → threshold). Gated on row id, not category or structural shape
// — `threshold_ladder` is the identical shape (one block, repeat 1, several
// sequential work steps, scaling: 'fixed') and nothing in the v2 schema marks
// "this is a progression, not a ladder"; row id is the only honest signal
// available today. `thirdSecs` feeds the row's `{ kind: 'parameter',
// param: 'third_secs' }` length references — without it resolveMainSet
// throws (a missing parameter is a catalogue defect, not a soft failure).
/**
 * §40b Amendment 2 (Coaching Board 2026-09-04) — sizing for an EFFORT-GOVERNED row.
 *
 * The sibling of `pacedRepPlan` for rows it deliberately declines. `pacedRepPlan`
 * returns null the moment a work step has no pace, which is correct for it and left
 * `hill_reps`/`vert_hike_repeats` with no structure-driven sizing at all — they fell
 * back to distance ÷ easy pace, stating 39 minutes for a session whose own reps need
 * 24 inside a 20.1-minute main set.
 *
 * Prices every step of the row's own structure, including the two kinds it could not
 * price before:
 *   • `open` ("until ready")        → EFFORT_GOVERNED_RECOVERY_SECS
 *   • `to_landmark` ("to the hill") → EFFORT_GOVERNED_TRANSITION_MINS
 * Both are SIZING estimates and are never prescribed — see the config comment.
 *
 * Returns `standingMins` separately because a `stand` step covers no ground: the
 * distance estimate must exclude it or the session's distance inflates by the time
 * the runner spends still. (Walking and hiking DO cover ground, just slower than easy
 * pace — that residual over-estimate is pre-existing and untouched here.)
 *
 * Reads the ROW plus the resolved variant, not the session's `derived_set`, so it
 * runs before the set is built and cannot be fed a value it just produced.
 */
function effortGovernedPlan(
  row: SessionCatalogueRow | null | undefined,
  variant: { values: Record<string, number> } | null,
  pace: PaceGuide,
): { mainMins: number; standingMins: number } | null {
  if (!row || !isV2Structure(row.main_set_structure)) return null
  const parsed = StructureV2Schema.safeParse(row.main_set_structure)
  if (!parsed.success) return null
  const work = parsed.data.blocks.flatMap(b => b.steps).filter(s => s.role === 'work')
  // Effort-governed is the same structural test the rest of this file uses.
  if (work.length === 0 || !work.every(s => s.target.kind === 'effort')) return null

  const cfg = GENERATION_CONFIG
  const params = variant?.values ?? {}
  let mainMins = 0
  let standingMins = 0

  for (const block of parsed.data.blocks) {
    const repeat = typeof block.repeat === 'number'
      ? block.repeat
      : params[block.repeat.param]
    if (typeof repeat !== 'number') return null
    let blockMins = 0
    let blockStanding = 0
    let previousWorkMins = 0
    for (const step of block.steps) {
      let mins: number
      switch (step.length.kind) {
        case 'duration':   mins = step.length.secs / 60; break
        case 'distance':   mins = (step.length.m / 1000) * pace.minPerKmEasy; break
        case 'parameter': {
          const secs = params[step.length.param]
          if (typeof secs !== 'number') return null
          mins = secs / 60
          break
        }
        // "same as the previous work step" — the jog/walk back down.
        case 'mirror':     mins = previousWorkMins; break
        case 'to_landmark': mins = cfg.EFFORT_GOVERNED_TRANSITION_MINS; break
        case 'open':       mins = cfg.EFFORT_GOVERNED_RECOVERY_SECS / 60; break
        default:           return null
      }
      if (step.role === 'work') previousWorkMins = mins
      if (step.modality === 'stand') blockStanding += mins
      blockMins += mins
    }
    mainMins += repeat * blockMins
    standingMins += repeat * blockStanding
  }
  return mainMins > 0 ? { mainMins, standingMins } : null
}

function progressiveTempoPlan(
  row: SessionCatalogueRow | null, fitness: FitnessLevel, phase: PhaseType,
): { mainMins: number; thirdSecs: number } | null {
  if (!row || row.id !== 'progressive_tempo' || !isV2Structure(row.main_set_structure)) return null
  const cfg = GENERATION_CONFIG
  const mainMins = cfg.PROGRESSIVE_TEMPO_MAIN_MINS[fitness]?.[phase] ?? cfg.PROGRESSIVE_TEMPO_MAIN_MINS[fitness]?.build
  if (mainMins == null) return null
  // ⚠️ NO §9 GROWTH HERE, TRIED AND REVERTED (S9-QUALITY-MINUTES-01, 2026-10-27). Growing this dose to
  // `meetsQualityFloor` changed 177 more served plans than the board measured: duration-anchored beginners whose
  // smallest dose (15 min) is a 33-minute session, which §9's km check never reads. That is a prescription change for
  // beginners the sitting did not see; filed as S9-PROGRESSIVE-FLOOR-01. Distance-anchored output is held by
  // INV-PLAN-MIN-SESSION-SIZE (sweep 0, slow-goal clones 0).
  const thirdSecs = Math.round((mainMins * 60) / 3)
  return { mainMins, thirdSecs }
}

// Coaching Board 2026-09-03 — sizing for `tempo_continuous`'s v2 single-block
// continuous shape. Not reps (nothing repeats) and not a progression (single
// sustained pace throughout) — but the dose IS the same threshold-work band
// already ruled correct for the reps-scaled rows, so this reads
// THRESHOLD_WORK_TARGET_MINS directly rather than a new constant. Falls back
// to THRESHOLD_WORK_MIN_MINS for taper (no taper entry in the target table —
// same fallback pacedRepPlan already applies for goal_pace_sharpener, a
// taper-only row drawing from the same table).
/**
 * §85 (CB-CAT-01) — sizing for fixed-shape rows: pyramid, and (CB-CAT-02) ladder.
 *
 * A third `scaling: 'fixed'` shape, and like the two before it (`tempo_continuous`,
 * `progressive_tempo`) it gets its own sizer gated on row id. Nothing in the v2
 * schema distinguishes a pyramid from a ladder — both are one block, repeat 1,
 * several sequential work steps — so row id remains the only honest signal, as
 * `continuousThresholdPlan`'s own comment records.
 *
 * Unlike those two it reads NO config: a pyramid's dose IS its rungs, and the
 * variant supplies them. Summing the row's own steps is the whole calculation.
 *
 * DELIBERATELY NOT GENERALISED to every fixed row. `threshold_ladder` is the
 * identical shape and would be swept up by a generic version — changing what a
 * runner is prescribed, which is a board matter and not this ruling's scope. It
 * keeps the flat quality-session formula it has always used.
 */
/**
 * WORK minutes of a fixed-shape v2 row under a given variant (CB-CAT-02).
 *
 * Work steps only — recovery is not dose. Used by dose-aware variant selection
 * to compare a variant against the runner's band. Returns null when any length
 * cannot be resolved to minutes (a distance rep, a missing parameter), because
 * a partial sum compared against a band is worse than no comparison: it would
 * silently prefer whichever variant happened to be more parseable.
 */
function variantWorkMinutes(
  row: SessionCatalogueRow,
  variant: { values: Record<string, number> },
): number | null {
  if (!isV2Structure(row.main_set_structure)) return null
  const parsed = StructureV2Schema.safeParse(row.main_set_structure)
  if (!parsed.success) return null
  let secs = 0
  for (const block of parsed.data.blocks) {
    const repeat = typeof block.repeat === 'number' ? block.repeat : 1
    for (const step of block.steps) {
      if (step.role !== 'work') continue
      const len = step.length
      const v = len.kind === 'duration' ? len.secs
        : len.kind === 'parameter' ? variant.values?.[len.param]
        : undefined
      if (typeof v !== 'number') return null
      secs += v * repeat
    }
  }
  return secs > 0 ? secs / 60 : null
}

function fixedShapePlan(
  row: SessionCatalogueRow | null | undefined,
  variant: { values: Record<string, number> } | null,
  pace: PaceGuide,
  // §22's goal-pace-week override, as `pacedRepPlan` already takes it. WITHOUT
  // this the rungs render at goal pace (the row is renamed "10K-pace pyramid")
  // while the distance is priced at T — the session's stated distance disagrees
  // with its own steps, which is the §8 defect this sizer exists to prevent.
  goalPaceMinPerKm: number | null = null,
): { mainMins: number; workPaceMinPerKm: number } | null {
  // CB-CAT-02 — `threshold_ladder` joins `threshold_pyramid` here. Measured
  // before extending: those two rows were 36 of 306 quality sessions (11.8%)
  // still taking the flat QUALITY_SESSION_PCT_OF_WEEKLY share after
  // SIZING-REALLOC-01 closed for the other nine, so a 3-5-8-5-3 ladder with 90s
  // jogs — 30 minutes of work — could state a duration its own structure does
  // not fit (McMillan: "the runner finds out on the road").
  //
  // Still an explicit ALLOWLIST rather than "every fixed row", because a row
  // joining it changes the length the runner is told, which is a board matter.
  // CB-HMPACE-SIZING-01 (2026-09-10) — `hm_pace_intervals` joins them, and it is
  // the clearest case yet. MEASURED on generated plans: an intermediate runner was
  // told **45 min** for a session whose main set alone needs **57** — over 70 with
  // warm-up and cool-down. threshold_ladder OVERSTATED (61 for 50); this
  // UNDERSTATES, which is the direction that costs a day-job runner their evening
  // (McMillan). Invisible until 2026-09-10 because the row was v1 and had no
  // derived set to compare a stated duration against: the migration EXPOSED this,
  // it did not cause it. Dose is untouched — 4 x 2 km at HM pace, exactly as
  // before (Willy's condition: the stated number yields, never the session).
  // MP-BLOCKS-ONE-BLOCK-01 (§19 Am.2, Coaching Board 2026-10-28) — `mp_blocks` joins them: it is now one continuous
  // 4 km at goal pace, a fixed shape priced from its own literal step. Dose unchanged (it sized to one 4 km block for
  // every runner as a reps row); the 3-minute jog after it is gone.
  // ADR-027 B3 D3 — the allowlist is now the ROW's own `sized_from_steps`, not a set written out
  // here. It held the same four ids; the two checkers held a DIFFERENT two, which is what the
  // sitting's "a row attribute, not a list in the checker" removes. Still an explicit opt-in per
  // row rather than "every fixed row", because a row joining it changes the length the runner is
  // told, which is a board matter — the paragraph above is that reasoning and it is unchanged.
  if (!row?.sized_from_steps || !isV2Structure(row.main_set_structure)) return null
  const parsed = StructureV2Schema.safeParse(row.main_set_structure)
  if (!parsed.success) return null
  let totalSecs = 0
  for (const block of parsed.data.blocks) {
    const repeat = typeof block.repeat === 'number' ? block.repeat : 1
    for (const step of block.steps) {
      const len = step.length
      // CB-HMPACE-SIZING-01 — DISTANCE steps are priced against the step's own
      // anchor, the same way `pacedRepPlan` prices them (`v2StepMinutes`). Before
      // this, a distance-based fixed-shape row fell out of this sizer at the
      // `typeof secs !== 'number'` guard below and silently kept the flat share —
      // so adding such a row to the allowlist above would have changed nothing
      // and looked like it had worked.
      const secs = len.kind === 'duration'
        ? len.secs
        : len.kind === 'parameter'
          ? variant?.values?.[len.param]
          : len.kind === 'distance'
            ? (() => {
                const mins = v2StepMinutes(step, pace, goalPaceMinPerKm)
                return mins > 0 ? mins * 60 : undefined
              })()
            : undefined
      // A missing parameter is a catalogue defect, not a runtime condition —
      // same posture as resolveMainSet, which throws on one. Here it means the
      // session cannot be sized from its structure, so fall back rather than
      // report a confidently wrong duration built from a partial sum.
      if (typeof secs !== 'number') return null
      totalSecs += secs * repeat
    }
  }
  if (totalSecs <= 0) return null
  // The row must have exactly ONE work anchor, and the session is priced at it.
  // A second anchor still returns null — a session priced at a pace half its work
  // is not run at is the defect this sizer exists to prevent, and that reasoning
  // is unchanged.
  //
  // CB-HMPACE-SIZING-01 — what changed is that the anchor no longer has to be 'T'.
  // The old assertion was written when both allowlisted rows were threshold rows,
  // so "one anchor" and "T" were the same statement. They are not: hm_pace_intervals
  // is HM-anchored, and under the old test it would have returned null and kept the
  // flat share — the allowlist entry above would have LOOKED applied and done
  // nothing. Priced through `resolveAnchorPace`, the single owner of anchor
  // pricing, so this and the derived set cannot disagree about what the pace is.
  // ADR-026 R1 — asks the OWNER instead of restating the rule. The paragraph above is
  // this predicate's reason and stays here; the predicate moved to `workAnchorOf` because
  // the HR band now needs the same answer and a second copy is the drift.
  const anchor = workAnchorOf(row)
  if (anchor == null) return null
  // §22's goal-pace override applies to a T-anchored row being run at goal pace;
  // it must not silently re-price a row anchored at something else.
  const workPaceMinPerKm = anchor === 'T' && goalPaceMinPerKm != null
    ? goalPaceMinPerKm
    : resolveAnchorPace(anchor as PaceAnchor, pace, goalPaceMinPerKm)
  if (workPaceMinPerKm == null) return null
  return { mainMins: totalSecs / 60, workPaceMinPerKm }
}

function continuousThresholdPlan(
  row: SessionCatalogueRow | null, fitness: FitnessLevel, phase: PhaseType,
  // §8 Amendment (2026-09-04) — floor protection, as `pacedRepPlan` has had since
  // goal_pace_sharpener. Optional so the invariant layer can call this for the
  // expected main-set minutes without needing paces.
  floor?: { minKm: number; easyPace: number; workPace: number },
): { mainMins: number; workSecs: number } | null {
  if (!row || row.id !== 'tempo_continuous' || !isV2Structure(row.main_set_structure)) return null
  const cfg = GENERATION_CONFIG
  let mainMins = cfg.THRESHOLD_WORK_TARGET_MINS[fitness]?.[phase] ?? cfg.THRESHOLD_WORK_MIN_MINS
  // D-21 / §52b — a floor a valid input cannot satisfy is a defect in the code
  // enforcing it, not an acceptable session. Segment pricing shrank the delivered
  // distance, and this shape had NO floor protection (pacedRepPlan did), so a
  // low-volume 10K taper produced a 4.5 km quality session against a 5 km floor.
  // Grown HERE rather than at the call site because `workSecs` must scale with
  // `mainMins` — the row's step length is a parameter, and growing one without
  // the other makes the session's own structure disagree with its duration.
  if (floor) {
    let guard = 0
    // §9 Amendment (S9-QUALITY-MINUTES-01) — met at QUALITY_FLOOR_MINS too; see pacedRepPlan.
    while (!meetsQualityFloor(mainMins, floor.workPace, floor.easyPace, floor.minKm) && guard++ < 60) {
      mainMins += 1
    }
  }
  return { mainMins, workSecs: Math.round(mainMins * 60) }
}

/** Distance of a structured session priced SEGMENT BY SEGMENT — warm-up and
 *  cool-down at easy pace, the main set at its own work pace (§8 Amendment,
 *  Coaching Board 2026-09-04). Shared by the sizing functions and their callers
 *  so a floor check can never be measured in different units from the session it
 *  guards — which is exactly how a 4.5 km session passed a 5 km floor. */

/**
 * The ONE sizer for a quality session — both weekly slots and the V2 resize seam call it.
 *
 * ⚠️ EXPORTED FOR `secondaryQualityFloor.test.ts` AND NO OTHER CALLER. The
 * `secondary_quality` floor is unreachable through `generateRulePlan` — a second quality
 * session needs `qualityCountInPeak > 1`, and that cohort's threshold dose enters sizing
 * at 8.33 km at its smallest (45,908 plans) — so a gate driving only the engine would
 * assert nothing. The export is the seam the gate needs.
 */
export function makeQualitySession(args: {
  weekN: number; day: Day; distKm: number; metric: 'distance' | 'duration'
  // S9-SECONDARY-FLOOR-PRECEDENCE-01 — `.quality` for the week's primary quality
  // session, `.secondary_quality` for its second. Both growth loops read it; both
  // used to read `.quality`, while the sizing BUDGET at the secondary call site
  // already read `.secondary_quality`. Only the floors disagreed with the budget.
  qualityFloorKm: number
  zones: ZoneTargets; pace: PaceGuide
  catalogueRow: SessionCatalogueRow | null
  phase: PhaseType; fitness: FitnessLevel; isDeload: boolean
  goalPace: string | null | undefined
  goalPaceWeek?: boolean
  distLabel?: string  // e.g. "10K", "HM" — used when goalPaceWeek triggers race-distance-named session
  // Plan-level mutable flag for the first-threshold cue (§1/Q2). makeQualitySession
  // owns the decision using its own category/vo2max/goal-pace predicates so no
  // classification logic is duplicated at the call site; it flips the flag when it
  // actually places the cue. Absent → cue never placed (safe degradation).
  cueCtx?: { thresholdCuePlaced: boolean }
  // TENK-SIM-ONE-REP-01 — the race distance, for the race-specific rep floor (see pacedRepPlan).
  raceDistanceKm?: number
}): Session {
  const { weekN, day, distKm, metric, zones, pace, catalogueRow, phase, fitness, isDeload, goalPace, goalPaceWeek, distLabel, cueCtx } = args

  // SC-09 / CD-17a — pick the variant for a parameterised row.
  //
  // Deterministic on weekN so a plan alternates its rep lengths rather than
  // repeating one, which is what makes ONE row satisfy §53's variety rule: the
  // label template renders the parameter, so "Hill reps — 45s" and
  // "Hill reps — 90s" count as distinct labels from a single entry.
  const variant = (() => {
    const p = catalogueRow?.parameterisation
    if (!p || p.variants.length === 0) return null
    // CB-CAT-02 (2026-09-04) — dose-aware selection, OPT-IN per row.
    //
    // For a fixed-shape row the variant IS the dose: `threshold_pyramid`'s two
    // rung sets are 16 and 23 minutes of threshold work, and rotating them by
    // week number made it the one session in the plan that ignored the runner's
    // band entirely — an experienced runner could draw the 16 and an
    // intermediate the 23. Picking the variant whose own work minutes land
    // closest to `THRESHOLD_WORK_TARGET_MINS[fitness][phase]` is what makes a
    // declaration reach a fixed-shape session at all.
    //
    // Rotation stays the default and every other row keeps it: variants are
    // normally a VARIETY dial (45s vs 90s hill reps are different sessions to
    // run), and converting that to "always the biggest" would raise load under
    // the name of selection — Seiler's condition on this ruling.
    if (p.select_by === 'dose' && catalogueRow) {
      const cfg = GENERATION_CONFIG
      const band = cfg.SESSION_WORK_OVERRIDE_MINS[catalogueRow.id]?.target
        ?? (catalogueRow.category === 'vo2max'
          ? cfg.VO2MAX_WORK_TARGET_MINS
          : cfg.THRESHOLD_WORK_TARGET_MINS)
      const target = band[fitness]?.[phase]
      // No target for this fitness x phase cell (a taper, say) — fall through to
      // rotation rather than inventing one. Absence is not zero.
      if (typeof target === 'number') {
        let best = p.variants[0]
        let bestGap = Infinity
        for (const v of p.variants) {
          const mins = variantWorkMinutes(catalogueRow, v)
          if (mins == null) continue
          const gap = Math.abs(mins - target)
          // Strict `<` keeps the FIRST variant on a tie, so the smaller shape
          // wins an exact draw and regeneration stays deterministic.
          if (gap < bestGap) { best = v; bestGap = gap }
        }
        if (bestGap < Infinity) return best
      }
    }
    return p.variants[weekN % p.variants.length]
  })()

  // Moved ahead of repPlan/derivedSet (Coaching Board 2026-09-03) — both need
  // to know whether THIS session is goal-paced before they resolve the row's
  // pace anchor, not after. isVo2max/catalogueRowGoalPace/useGoalPace govern
  // the session's overall label/pace_target below exactly as before; the
  // NEW dependency is that a threshold-category v2 row's T-anchored work
  // step must ALSO resolve to goal pace when useGoalPace is true, or its
  // derived_set silently disagrees with the label sitting next to it (found
  // via a real generated plan: tempo_cruise_short's label correctly read
  // "10K-pace progression" at goal pace while its derived_set showed true
  // threshold pace underneath — the exact class of bug §19 exists to catch,
  // just not one §19 itself could see since it checks label against
  // pace_target, not against derived_set).
  const isVo2max = catalogueRow?.category === 'vo2max'

  // Is this session governed by EFFORT rather than pace? True when the row's v2
  // work steps carry an effort target and no pace.
  //
  // This is the first session type where effort is the primary prescription
  // rather than a supporting note (§41). A hill rep has no pace and cannot have
  // one — the gradient decides it — so prescribing `intervalPaceStr` here
  // because the row is categorised `vo2max` would ship a number the runner
  // cannot act on and that §19 would then "verify" against a label. The
  // absence of a pace is the prescription.
  //
  // HOISTED ABOVE `useGoalPace` (Coaching Board 2026-09-04, §40b veto) — it used
  // to be computed ~40 lines below, which meant §22's goal-pace override could
  // not see it and claimed effort-governed rows for itself. See the veto note on
  // `useGoalPace` immediately below.
  // 🔴 THIS WAS AN INLINE IIFE AND `hrBand.ts` HELD A BYTE-IDENTICAL COPY OF IT, whose own doc comment
  // points back here (*"`ruleEngine.ts:1513` — a row is effort-governed when every v2 work step is anchored
  // to an EFFORT rather than a pace"*). It was extracted and the original was never removed, so the
  // predicate had two writings agreeing by accident — `DELOAD-OWNER-01` / `SESSION-KM-01`'s class.
  // Collapsed to the single owner 2026-11-12, found by `/code-review` of `ULTRA-VOICE-REPURPOSED-01`
  // while reaching for the right name for the same question. `verify:parity` IDENTICAL.
  const isEffortGoverned = isEffortGovernedRow(catalogueRow)

  // Catalogue rows can request goal-pace prescription intrinsically (not
  // conditional on goalPaceWeek) — v1 rows via `work.pace_target: 'goal'`
  // (goal_pace_sharpener), v2 rows via a work step anchored `'goal'`
  // (tenk_pace_intervals, migrated 2026-09-03). Checked structurally, not by
  // row id (INV-CLASS) — reads whichever shape the row is actually in rather
  // than assuming v1, which silently stopped matching tenk_pace_intervals
  // the moment it migrated and desynced its top-level pace_target from its
  // own (correctly goal-paced) derived_set.
  const catalogueRowGoalPace = catalogueRow?.category === 'race_specific' && (() => {
    const ms = catalogueRow.main_set_structure
    if (isV2Structure(ms)) {
      const parsed = StructureV2Schema.safeParse(ms)
      if (!parsed.success) return false
      return parsed.data.blocks.flatMap(b => b.steps)
        .some(s => s.role === 'work' && s.target.kind === 'pace' && s.target.anchor === 'goal')
    }
    return (ms as { work?: { pace_target?: string } }).work?.pace_target === 'goal'
  })()
  // §40b VETO — Coaching Board 2026-09-04, unanimous. An effort-governed row is
  // EXCLUDED from §22's goal-pace override entirely: label, pace_target and
  // derived_set.
  //
  // Before this, a time-targeted 100K could draw `vert_hike_repeats` — a power-
  // hiking climb session whose own steps read "hands on quads, short steps" and
  // "walk back down", prescribed at `target: { kind: 'effort', rpe: 6 }` — and
  // ship it to the runner as "100K-pace intervals" with a pace target of
  // 8:14–8:34 /km. §40b is explicit that an effort-governed session "does not
  // invent a number the runner cannot act on"; §22's override invented exactly
  // that number. The tension was named in a comment further down this function
  // and deferred to this board rather than resolved; measured at 4 occurrences
  // in 5,392 swept plans, 100K-only in that sample but distance-agnostic in
  // mechanism — any future effort-governed row on a time-target plan inherits it.
  //
  // `isVo2max` alone did not cover it: `vert_hike_repeats` is `ultra_specific`,
  // and keying on category would only ever chase the categories that exist today.
  // The test is STRUCTURAL (does the row's work step carry a pace at all?) —
  // INV-CLASS, same reason the goal-pace checks above read the row's shape rather
  // than its id.
  // §85 — a mixed-pace row is excluded here for the same reason effort-governed
  // rows are: see hasMixedWorkAnchors.
  const isMixedPaceRow = hasMixedWorkAnchors(catalogueRow)
  // §85 Am. — the FIFTH exemption. A CV row is authored at CV because CV is the
  // point; repainting it at goal pace is the §19 header-vs-work defect that
  // `INV-PLAN-HEADER-PACE-MATCHES-WORK` fired 3,232 times on, every one a CV row.
  const isCvAnchoredRow = hasCvAnchoredWork(catalogueRow)
  // §120 Amendment 2 — the override does not reprice past the reachability line. With it, §22's MUST would price a
  // threshold row at a pace the runner cannot run (measured: at 15% past fitness, 100% of such sessions faster than T).
  const useGoalPace = (goalPaceWeek === true || catalogueRowGoalPace)
    && !isVo2max && !isEffortGoverned && !isMixedPaceRow && !isCvAnchoredRow && !!goalPace && !pace.goalWithheld
  const goalCenterMins = useGoalPace ? paceStrToMins(goalPace!) : null
  // A threshold row's work step is authored at 'T' because that's what it
  // means on an ordinary week; race_specific rows are already intrinsically
  // 'goal'-anchored (catalogueRowGoalPace already found this) so need no
  // substitution. Shared by repPlan's sizing and derivedSet's display below —
  // both must agree, or the rep structure silently disagrees with its label.
  const substituteThresholdWithGoal = useGoalPace && catalogueRow?.category !== 'race_specific'

  // SC-08 vo2max, generalised to threshold/race-pace rows (Coaching Board
  // 2026-09-03) — the scaled rep count for a v2 paced-rep row (null
  // otherwise). Feeds the derived set's `reps` parameter AND makes the
  // session structure-driven (its size is the rep structure, not weekly ×
  // 18%). `goalPaceMinPerKmForSizing` doubles as the sizing pace for a
  // threshold row's T-anchored work step when useGoalPace is true (see
  // resolveAnchorPace's caller below) — a goal-paced threshold session sizes
  // itself at the pace it will actually be run at, not at generic T-pace.
  const goalPaceMinPerKmForSizing = goalPace ? paceStrToMins(goalPace) : null
  const repPlan = pacedRepPlan(
    catalogueRow, fitness, phase, pace, goalPaceMinPerKmForSizing,
    args.qualityFloorKm,
    substituteThresholdWithGoal, args.raceDistanceKm ?? null,
  )

  // §19 Amendment 2 (Coaching Board 2026-10-28, S9-ONE-REP-01) — a "repeats" session must repeat. For a slow runner a
  // single rep can fill the dose band, and since the 35-minute floor nothing grows it to two. Where the row declares a
  // same-stimulus sibling, that row is delivered in this slot, sized by its own structure. Decided here, the one sizer,
  // so both quality slots and the V2 resize share it. Nothing above this line has a side effect, so re-entering is
  // safe; the sibling names no sibling of its own (asserted in tests), so it cannot loop. `rowUsage` keeps the row the
  // selector picked: measured, §53's variety checks do not move.
  // Second sitting (2026-10-28): the sibling answers to the SELECTED row's phase eligibility (Cruise is build-only and
  // lands in peak, by ruling), and must be at least as eligible on every other axis this bypasses; asserted in
  // repeatsRepeat.test.ts.
  if (catalogueRow?.one_rep_sibling && repPlan && repPlan.reps < GENERATION_CONFIG.REP_ROW_MIN_REPS) {
    const sibling = V1_SESSION_CATALOGUE.find(r => r.id === catalogueRow.one_rep_sibling)
    if (sibling) return makeQualitySession({ ...args, catalogueRow: sibling })
  }

  // Coaching Board 2026-09-03 — progressive_tempo's continuous-shape sizing
  // (see progressiveTempoPlan). Null for every other row; mainMins feeds
  // effectiveDistKm below the same way repPlan.mainMins does, and thirdSecs
  // feeds the row's three `{ kind: 'parameter', param: 'third_secs' }` steps.
  const progTempoPlan = progressiveTempoPlan(catalogueRow, fitness, phase)

  // §40b Amendment 2 (Coaching Board 2026-09-04) — structure-driven sizing for the
  // rows `pacedRepPlan` declines. Null for every paced row.
  const effortPlan = effortGovernedPlan(catalogueRow, variant, pace)

  // §85 / CB-CAT-02 — fixed-shape rows sized by summing their own steps.
  // Null for every other row.
  // MP-BLOCKS-ONE-BLOCK-01 — a row whose work is anchored to goal pace needs the goal pace to be priced at all;
  // without it `resolveAnchorPace('goal', …)` is null and the row falls to the generic share (54–100 min measured).
  // §99 Am. 1 (CHECK-FIXED-SHAPE-DISTANCE-STEP-01): an HM row too. §120 makes its anchor the goal pace on a timed half, so
  // the card showed the goal pace while the time was worked out at current fitness, up to 27 minutes short.
  const fixedShape = fixedShapePlan(
    catalogueRow, variant, pace,
    substituteThresholdWithGoal || (catalogueRow != null && requiredPaceAnchors(catalogueRow).some(a => a === 'goal' || a === 'HM'))
      ? goalPaceMinPerKmForSizing : null,
  )

  // Coaching Board 2026-09-03 — tempo_continuous's single-block continuous
  // sizing (see continuousThresholdPlan). Null for every other row.
  const contTempoPlan = continuousThresholdPlan(catalogueRow, fitness, phase, {
    minKm: args.qualityFloorKm,
    easyPace: pace.minPerKmEasy,
    workPace: pace.minPerKmQuality,
  })

  // `isEffortGoverned` is defined above, hoisted ahead of `useGoalPace` by the
  // §40b veto (Coaching Board 2026-09-04) — it must be known before §22's
  // goal-pace override decides whether it owns this session.

  const effortRpe = (() => {
    if (!isEffortGoverned || !catalogueRow) return null
    const parsed = StructureV2Schema.safeParse(catalogueRow.main_set_structure)
    if (!parsed.success) return null
    const work = parsed.data.blocks.flatMap(b => b.steps)
      .find(st => st.role === 'work' && st.target.kind === 'effort')
    return work && work.target.kind === 'effort' ? work.target.rpe : null
  })()

  // SC-08b — resolve a v2 row's shape against this runner's paces.
  //
  // ANCHORS RESOLVE TO PACES HERE AND NOWHERE ELSE. A catalogue row never
  // contains a number; the runner's own paces supply them. Anchors that do not
  // apply to this runner are simply absent — a beginner has no marathon pace,
  // and `goal` exists only for a time target — and resolveMainSet degrades the
  // step to its zone or RPE rather than inventing a figure.
  const derivedSet = (() => {
    if (!catalogueRow || !isV2Structure(catalogueRow.main_set_structure)) return null
    const parsed = StructureV2Schema.safeParse(catalogueRow.main_set_structure)
    // A malformed v2 row is a data defect caught by INV-CAT-V2-WELL-FORMED at
    // the catalogue level. Failing soft here keeps generation working (ADR-006's
    // posture) rather than denying a runner a plan over a bad row.
    if (!parsed.success) return null
    const anchors: PaceAnchorMap = {
      // The fitness-derived base is `fitnessAnchorMap`'s, so a recalibration
      // re-prices the SAME map rather than a second copy of it. The three
      // goal-aware overrides below stay here, because none of them moves when a
      // benchmark moves (RECAL-PACE-TWO-WRITER-01 / §125).
      ...fitnessAnchorMap(pace),
      // Band, not the bare goalPace point — matches paceTarget's own
      // paceBandStr(goalCenterMins, 2) below exactly, so the derived_set's
      // displayed pace and the session's headline pace_target read as the
      // same prescription formatted the same way, not just the same number.
      ...(substituteThresholdWithGoal && goalCenterMins != null
        ? { T: paceBandStr(goalCenterMins, 2) } : {}),
      // CAT-ROW-ELIGIBILITY-01 — the DISPLAY half of the HM anchor. This map and
      // `resolveAnchorPace` are two resolvers for the same question (which pace
      // does this anchor mean for this runner?), one returning a band string for
      // the derived set and one a numeric for sizing. Adding HM to only the
      // numeric one shipped 859 sessions reading "HM-pace reps" with NO pace at
      // all — caught by INV-PLAN-DERIVED-SET-PACED. Both are null for exactly the
      // same runners (§24b), so the selector's gate stays consistent with both.
      // §120 — the DISPLAY half of the HM anchor, resolved through the SAME
      // owner as the sizing half. It previously read `pace.hmPaceStr` directly,
      // which was correct only while the anchor meant "current HM pace"; §120
      // makes it mean "the pace of the race you are training for" on a
      // time-target plan, and two resolvers answering that question from two
      // sources is how CAT-ROW-ELIGIBILITY-01 shipped 859 sessions reading
      // "HM-pace reps" with no pace at all. Band width 2 when substituted, to
      // match `T`'s goal band above exactly; the unsubstituted case keeps its
      // authored ±3s string.
      ...(() => {
        const hm = resolveAnchorPace('HM', pace, goalPaceMinPerKmForSizing)
        if (hm == null) return {}
        return { HM: goalPaceMinPerKmForSizing != null ? paceBandStr(hm, 2) : pace.hmPaceStr! }
      })(),
      // §120 Am. 2 — not offered past the line, matching `resolveAnchorPace('goal')`, or a non-work step anchored 'goal'
      // would render the withheld pace while sizing treated it as absent.
      ...(goalPace && !pace.goalWithheld ? { goal: goalPace } : {}),
    }
    const params = {
      ...(variant?.values ?? {}),
      ...(repPlan ? { reps: repPlan.reps } : {}),
      ...(progTempoPlan ? { third_secs: progTempoPlan.thirdSecs } : {}),
      ...(contTempoPlan ? { work_secs: contTempoPlan.workSecs } : {}),
    }
    return resolveMainSet(parsed.data, { anchors, easyPaceStr: pace.easyPaceStr, params, goalPaced: substituteThresholdWithGoal })
  })()

  // Fallback label if no catalogue row matched (e.g. 5K/10K taper week).
  const fallbackLabel = phase === 'taper' ? 'Tempo run — short'
    : phase === 'peak' && fitness !== 'experienced' ? 'Cruise intervals'
    : 'Tempo run'

  // CoachingPrinciples §19 — session label must match prescribed physiology.
  // VO2max-categorised sessions get true I-pace (Z4–Z5). Threshold and the rest
  // get T-pace (Z3). VO2max keeps its label even in goal-pace weeks — the
  // physiology of true I-pace work is too valuable to lose for label specificity.
  // CoachingPrinciples §22 — second-half quality of time-targeted plans is
  // race-specific. When goalPaceWeek is set and the session is not vo2max,
  // override prescription to goal pace and rename label.

  // SC-02 / CD-15 (§19, §33) — an AEROBIC catalogue row selected into a quality
  // slot is prescribed at threshold pace by the final branch below, in the zone its T-anchored
  // band falls in (ADR-026 — "Zone 4" for a trained runner, "Zone 3–4" for one less trained).
  // Keeping the row's own name ships a session whose label says easy and whose
  // prescription says threshold: "Steady aerobic" at T-pace in the grey zone,
  // which is what every 5K and 10K build week contained until this landed.
  // (Cause: no threshold row is eligible for 5K/10K, so the selector falls back
  // to aerobic — SC-04 fixes the eligibility; this fixes the honesty, and the
  // board ruled it ships unconditionally without waiting.)
  //
  // §33 sanctions renaming a repurposed row and REQUIRES the borrowed voice be
  // replaced — an aerobic row's "most of the work happens here" note is wrong
  // on a threshold session. Keyed on the structural category, never the label
  // (INV-CLASS), same as the §1/Q2 cue below.
  //
  // 🔴 `ultra_specific` JOINS `aerobic` HERE (`ULTRA-VOICE-REPURPOSED-01`, 2026-11-12). The same three
  // sites below then do the whole job, which is why this is one predicate term and not label machinery.
  // Measured on E6 (50K) as generated today: `Ultra race simulation` delivered as **78 min at Zone 3,
  // 4:45–5:20 /km, RPE 7** carrying *"Eat on the clock. Hunger is too late."* — you do not fuel a
  // 78-minute tempo, and the row exists to rehearse fuelling it is too short to do (Sims,
  // `CAT-ULTRA-FUELLING-01`); and `Back-to-back long` at the same prescription carrying *"Sunday is
  // meant to feel heavy. That's the adaptation."* while the Sunday two days later is a normal Z2 long
  // run. **The note narrates a weekend that is not prescribed.** §33's own words transfer verbatim: the
  // borrowed voice "describes a Zone 2 run and is false on a session prescribed at T-pace."
  //
  // ⚠️ `isEffortGoverned` IS THE DISCRIMINATOR AND THE CATEGORY ALONE WOULD BE WRONG.
  // All four ultra rows are `category: 'ultra_specific'`, `vert_hike_repeats` included — and that one
  // must NOT be caught: §40b Am. 4 delivers it correctly (**86 min at Zone 2, RPE 6, no HR band**) and
  // its voice is true. The split is visible in the output itself: the two defective rows carry an HR
  // band and a pace target because they are PACED; the climb row carries neither because its work steps
  // are effort-targeted.
  //
  // 🔴 THE FIRST CUT SPELLED THIS `effortPlan === null` AND THAT IS A WEAKER TEST (`/code-review`).
  // `effortGovernedPlan` is a SIZING helper: it returns null when a row is not effort-governed AND when
  // it is but its `repeat` param cannot be resolved from the variant. So an unresolvable effort row would
  // have read as paced and taken §33's threshold voice plus the §1/Q2 grey-zone cue onto an RPE-6 hike.
  // Not reachable with today's two effort rows, which is exactly why it would have survived. The property
  // wanted is "is this row effort-governed", and `isEffortGoverned` (one owner, in `hrBand.ts`) is it.
  //
  // ⚠️ WHY THIS SHIPS WHILE `SIG-ULTRA-UNBUILT-01` IS OPEN, since the item itself said to decide the
  // slot first. That blocker is **SLT-gated on ultra ACQUISITION**, so the board cannot sit until an
  // ultra runner exists — which means the first real ultra runner would receive the false voice BEFORE
  // the ruling that might delete the session. Production today: **1 stored ultra plan, the demo
  // account's, generated 2026-05-28 by an older engine — its rows are correctly Zone 2 with honest
  // notes and carry none of this.** So nobody is affected either way, and if the slot is later removed
  // this term simply matches nothing. There is no label machinery to unwind.
  const rowRepurposedAsQuality = !useGoalPace && !isVo2max
    && (catalogueRow?.category === 'aerobic'
      || (catalogueRow?.category === 'ultra_specific' && !isEffortGoverned))

  let label: string
  let minPerKm: number
  let paceTarget: string
  // MAXHR-AGE-ABSENT-01 — `string | undefined`, because a runner with no age and no max has no
  // zones at all and §14 Amendment 2 is explicit that the field then STAYS ABSENT: *"a zone
  // without an hr_target is a label about nothing."* The pair is omitted together below.
  let zone: string | undefined
  // §40b Am.4 — `undefined` where an effort-governed session carries no band at all.
  let hrTarget: string | undefined

  if (useGoalPace && goalCenterMins != null) {
    // Override label only when the override is the source of goal-pace.
    // When the catalogue row already names itself goal-pace work (e.g.
    // "Goal-pace sharpener"), preserve the catalogue name.
    //
    // CoachingPrinciples §53 / LABEL-VARIETY-01 — the trailing word is the
    // session's SHAPE, not its phase. A peak block draws several distinct rows
    // (a ladder, a continuous tempo, a progressive tempo); naming them all
    // "{dist}-pace intervals" collapsed up to eight sessions to one name, which
    // reads as monotony and tripped §53's label cap. Deriving the word from the
    // row's own structure keeps "{dist}-pace" — the fragment every §22/§19 check
    // keys on — as the stable lead, while restoring the honest distinction: a
    // goal-pace session run as a ladder IS a ladder. Same row → same word, so
    // real repetition still reads as repetition (this does not paper over
    // CAT-ULTRA-THIN-01). Taper keeps its "sharpener" flavour (§6 — sharpen,
    // don't build); build/peak with no resolvable shape fall back to the old
    // phase-flavoured word so behaviour is unchanged where a row is absent.
    // LBL-01 (Coaching Board 2026-09-04) — BUILD now takes the row's shape word
    // too. This is a REVERT of LABEL-VARIETY-01's build/taper carve-out, not a
    // new rule, and recording it as a revert is the point: that carve-out's
    // stated reason was "§53 counts by label", and §53 stopped counting labels
    // 62 minutes later the same morning (`a4db6aa` 08:17 → `1021013` 09:19,
    // 2026-08-21, CAT-ULTRA-THIN-01 — "Counts the ROW, not the label"). Nobody
    // removed the constraint once its reason was deleted. Written down so the
    // next reviewer does not re-add it from the old comment.
    //
    // The cost was label honesty: every build goal-paced session said
    // "progression" whatever the row was, so `tempo_cruise_short` (4 × 5 min
    // cruise intervals — nothing progresses) and `progressive_tempo` shipped
    // under ONE name in consecutive weeks. Measured across 5,392 plans:
    // 12.5–19.1% of plans at every distance except 5K, with up to FOUR
    // structurally different rows sharing a name at marathon and above.
    //
    // TAPER IS DELIBERATELY UNCHANGED, against the ruling's "every phase"
    // wording, because the measurement did not support it: taper collisions are
    // **0% at every distance**. And "sharpener" is a PURPOSE word (§6 — sharpen,
    // don't build), not a shape claim. The defect is a shape word attached to
    // the wrong shape; a purpose word makes no shape claim to be wrong about.
    // Changing taper would have been an unforced change with no evidence.
    //
    // Build/peak with no resolvable shape still fall back to the generic
    // "intervals" so behaviour is unchanged where a row is absent.
    //
    // KNOWN RESIDUAL, and it is honest: `tempo_cruise` and `tempo_cruise_short`
    // both resolve to "reps", so they still share a label at 5K/10K (the only
    // distances where both are eligible). They genuinely ARE the same shape,
    // differing only in rep length — so the shared word is accurate, and §53
    // still tells them apart because it counts the row. What this fix removes is
    // the DISHONEST collision, not every collision.
    //
    // The §22/§40b tension this comment used to defer ("its being goal-paced at
    // all is board territory") was RESOLVED by the 2026-09-04 veto: an effort-
    // governed row never reaches this branch at all — `useGoalPace` excludes it.
    // The `isEffortGoverned` guard below is now unreachable-by-construction and
    // is kept as a defensive belt: if a future change reopens the path, the label
    // degrades to the generic rather than claiming a shape a hike does not have.
    // `INV-PLAN-EFFORT-GOVERNED-NOT-GOAL-PACED` is the check that would catch it.
    const overrideShape =
      phase === 'taper'
        ? 'sharpener'
        : ((isEffortGoverned ? null : goalPaceShapeWord(catalogueRow)) ?? 'intervals')
    // D2 — the runner-facing name, not the enum value. See
    // `raceDistanceDisplayName`: `distLabel` is a RaceDistanceKey, and
    // 'MARATHON' shipped as "MARATHON-pace reps" on the published pages.
    const overrideLabel = distLabel
      ? `${raceDistanceDisplayName(distLabel)}-pace ${overrideShape}`
      : 'Goal-pace cruise intervals'
    label = catalogueRowGoalPace
      ? (catalogueRow?.name ?? fallbackLabel)
      : overrideLabel
    minPerKm = goalCenterMins
    paceTarget = paceBandStr(goalCenterMins, 2)
    // §83 Amendment (GOALPACE-5K-01, Coaching Board 2026-10-23) — the zone and HR of goal-paced work
    // follow where its PACE sits in this runner's ladder, not the row's category. A 5K goal pace
    // closer to interval pace than to threshold pace is interval effort; it used to carry the
    // threshold band (148-162 bpm for a runner whose all-out 5K, slower than her goal, averaged 163).
    ;({ zone, hr: hrTarget } = racePacedZone(goalCenterMins, pace, zones))
  } else if (isEffortGoverned) {
    // SC-09 / CD-17a — NO PACE, deliberately. Placed before the vo2max branch
    // because `hill_reps` is categorised vo2max and would otherwise inherit
    // interval pace, which is the defect this session exists to avoid.
    //
    // The label renders the variant: "Hill reps — 45s".
    label = variant && catalogueRow?.parameterisation
      ? catalogueRow.parameterisation.name_template.replace('{param}', variant.label_suffix)
      : (catalogueRow?.name ?? fallbackLabel)
    // Duration still needs a pace to estimate against; easy pace is the honest
    // choice, since the climb is short and most of the session is transition
    // and recovery. It is NOT surfaced as a target — see paceTarget below.
    minPerKm = pace.minPerKmEasy
    paceTarget = ''
    // 🔴 §40b AMENDMENT 4 (Coaching Board 2026-11-02, ULTRA-ROWS-PRICED-AS-QUALITY-01).
    //
    // These two lines used to read `zones.intervalsZone` / `zones.intervalsHR`, and that
    // is the FOURTH surface Amendment 1 did not enumerate. It excluded effort-governed
    // rows from §22 across "the label, the `pace_target` and the `derived_set`" — three
    // surfaces — and the zone and HR were set from the interval band regardless.
    //
    // §40b's own body names the result as its counter-example: *"A zone alone does not
    // satisfy it — 'Zone 4–5' describes a physiological band, not an instruction a runner
    // can execute on a hill."* Measured on 18 time-targeted ultra plans: `vert_hike_repeats`
    // — power hiking, `rpe: 6`, steps "hands on quads, short steps, tall chest" and "walk
    // back down", row declaring `['Z2']` — was delivered as **Zone 4–5 with an interval HR
    // band**, in peak, two days before the long run. Willy and Blagrove, binding: chasing
    // that band means running the climb, which is a different exercise.
    //
    // The zone is READ from the row (§107's `zoneStringFromZoneKeys`), never authored
    // beside it — `hill_reps` declares `['Z4','Z5']` and is unchanged by construction,
    // which is the whole reason this is derived rather than special-cased.
    zone = zoneStringFromZoneKeys(catalogueRow?.intensity_zones) ?? zones.intervalsZone
    // ⚠️ OMITTED, NOT EMPTY, and the difference is load-bearing. `hrBandFor` treats a
    // non-string `hr_target` as "this session never had a band and must not acquire one",
    // so `''` would let `applyHrToPlan` put the interval band straight back on the next
    // HR recalculation. The RPE is the instruction (§40b).
    hrTarget = undefined
  } else if (isVo2max) {
    label = catalogueRow?.name ?? fallbackLabel
    minPerKm = pace.minPerKmInterval
    paceTarget = pace.intervalPaceStr
    // 🔑 ADR-026 §5 — the interval FLOOR becomes the CV ceiling, and that is what closes the
    // overlap rather than a chosen number. `anchorHrBand` does it for the `I` anchor by
    // construction (its floor is `VDOT_FRACTIONS.CV[1]`), so T · CV · I share their
    // boundaries: measured 160–167 / 167–173 / 173–185 at VDOT 41, max 185, rest 48.
    // ⚠️ Raising it IS a prescription change (158–185 → 173–185) and ships here deliberately,
    // in the same release as the threshold band, or the overlap exists between them.
    {
      const band = bandForAnchors(['I'], runnerBand(zones, pace))
      zone = band?.zone ?? zones.intervalsZone
      hrTarget = band?.hr ?? zones.intervalsHR
    }
  } else {
    // SC-02 — a repurposed aerobic row takes the engine's own threshold label
    // ("Tempo run" / "Cruise intervals" / "Tempo run — short"), which is what
    // this slot would have been called with no catalogue row at all. That is
    // exactly what it is: a threshold slot with nothing threshold to put in it.
    label = rowRepurposedAsQuality ? fallbackLabel : (catalogueRow?.name ?? fallbackLabel)
    // §85 — a mixed-pace rep displays its TIME-WEIGHTED MEAN, not the category
    // band. `pacedRepPlan` already computes it (total work time over total work
    // distance); reading it here is what keeps the header honest about a session
    // whose steps run either side of threshold, and what makes the ±3% margin
    // §19 was held to rely on something actually measured rather than assumed.
    //
    // ⚠️ HM-ANCHOR-VS-GOAL-01, 2026-09-22 — `isMixedPaceRow &&` REMOVED, and
    // that guard is the whole defect. §85 introduced the time-weighted mean for
    // over-unders and scoped it to them; every OTHER row fell through to the
    // generic threshold band no matter what its work steps were anchored to.
    // Measured on the sweep: 2,811 sessions displayed a pace their own reps
    // contradicted — `cv_intervals` (CV, faster than T) and `hm_pace_intervals`
    // (HM) in opposite directions, worst case 147 s/km. A runner reading the
    // header ran the reps up to 30 s/km too slow, which is the session gone.
    //
    // The honest answer was already computed and already scoped correctly:
    // `pacedRepPlan` resolves each work step through `resolveAnchorPace` and
    // applies §22's goal substitution only to `T` anchors, so its
    // `workPaceMinPerKm` IS this session's work pace for a single-anchor row as
    // much as for an over-under. Nothing new is derived here; a condition is
    // removed. Rows with no paced rep block (continuous shapes, v1 rows) keep
    // the threshold band, which is what they genuinely are.
    minPerKm = repPlan ? repPlan.workPaceMinPerKm : pace.minPerKmQuality
    // ⚠️ `derivedSet` IS THE LAST RESORT, NOT THE THRESHOLD BAND. `pacedRepPlan`
    // returns null for any row it cannot dose (continuous shapes, v1 rows, and a
    // paced-rep row whose rep length blows past the work-minute band) — and the
    // old fallback then printed the generic threshold band over reps the session
    // had already resolved. Found by INV-PLAN-HEADER-PACE-MATCHES-WORK on its
    // first full run: 100 HM sessions reading 5:25-5:40 over work steps at
    // 10:27-10:53, an eight-minute-per-km lie, because the fix above only
    // reached rows that dose.
    //
    // ⚠️ DISPLAY ONLY — `minPerKm` above is deliberately untouched. It sizes the
    // session and therefore sets its prescribed DISTANCE at GENERATION, where
    // the two are computed together from one pace guide and cannot disagree.
    //
    // 🔴 THE COMMENT HERE USED TO SAY "§120 §6 parks it by name ('the sizing
    // twin of the header defect'). Raise it as its own item." THAT WAS STALE AND
    // IT NEARLY COST A BOARD SITTING. `SESSION-SIZING-ANCHOR-01` was raised,
    // measured and CLOSED AS A FALSE PREMISE — 1,320 quality sessions, 0 sized
    // at threshold while running elsewhere — and the register says in terms "do
    // not re-file it". The instruction outlived the question it was written for.
    // What IS live is the POST-GENERATION case the closed item never covered:
    // a recalibration moves the pace guide, so distance must be re-derived with
    // it (Coaching Board RECAL-SIZING-PROPERTY-01, §125).
    //
    // The header itself is `qualityHeaderPace`'s, and this call is the reason
    // that module exists — the expression was inline, so `applyRecalibration`
    // had nothing to share and wrote the category band instead.
    paceTarget = qualityHeaderPace({
      repWorkPaceMinPerKm: repPlan?.workPaceMinPerKm ?? null,
      derivedSet,
      categoryBand: pace.qualityPaceStr,
    })
    // ADR-026 R1/R2 — the band follows the anchor THIS SESSION was prescribed at.
    //
    // ⚠️ A REPURPOSED ROW IS NAMED EXPLICITLY, because its row cannot answer. §33 takes an
    // `aerobic` or non-effort-governed `ultra_specific` row into this slot and prescribes it at
    // T-pace; the row declares `E` / `Z2`, which is unbandable by ruling (§12's Z2 ceiling), so
    // asking the row would hand it `null` and leave it on the incoherent zone-table band while
    // its pace is a `T` pace. Everything else asks the row, which is how `cv_intervals` and
    // `tempo_over_under` get the CV+T union that IS the work they prescribe, and how
    // `progressive_tempo` (E+T) keeps its deliberate Z2–Z3 ramp by construction rather than by
    // a named exception — ADR-026 §5 requires both in as many words.
    {
      const band = bandForAnchors(anchorsForQualityPrescription(catalogueRow), runnerBand(zones, pace))
      zone = band?.zone ?? zones.qualityZone
      hrTarget = band?.hr ?? zones.qualityHR
    }
  }

  // Coach notes — must match the session's actual intent, not the underlying
  // catalogue row when the label has been overridden.
  // (CoachingPrinciples §33 — coach notes by session intent.)
  const notes: string[] = []
  if (useGoalPace && goalPace) {
    // Goal-pace override: synthesise a voice that matches the prescription.
    // Don't carry the catalogue's voice through (it belongs to whichever
    // category the selector fell back to — usually aerobic for 10K plans
    // where no 10K-eligible threshold row exists).
    notes.push(`${distLabel ? raceDistanceDisplayName(distLabel) : 'Goal'}-pace work. Target ${goalPace}. Controlled, even splits: exit each rep wanting more.`)
  } else if (isVo2max && catalogueRow?.coach_voice_notes) {
    // VO2max sessions keep their catalogue voice (the catalogue's vo2max
    // entries — Three minutes is long, Heroic openers ruin it — are correct).
    notes.push(catalogueRow.coach_voice_notes)
  } else if (rowRepurposedAsQuality) {
    // §33 — the borrowed aerobic voice ("Build the aerobic engine. Most of the
    // work happens here.") describes a Zone 2 run and is false on a session
    // prescribed at T-pace. Replace it rather than carry it through, and say
    // what the session actually is.
    notes.push('Threshold work: the pace you could hold for about an hour. Not a race.')
  } else if (catalogueRow?.coach_voice_notes) {
    notes.push(catalogueRow.coach_voice_notes)
    // 🔴 PEAK-RACEPACE-NOTE-01 — a peak race-pace note USED TO BE APPENDED HERE, gated on
    // `!coach_voice_notes.toLowerCase().includes('pace')`. It is deleted, not re-keyed, because
    // measurement showed it was wrong in BOTH directions and redundant in the third:
    //
    //   · WRONG WHERE IT FIRED: 14 of 14 across 1,070 cohort-grid plans landed on a `threshold`
    //     row — 100%. `cv_intervals` prescribes 4:39–4:51 /km in its own header and the note said
    //     "Target: 5:12 /km": a 20–40 s/km contradiction on the same card, in the SLOWER direction.
    //   · UNREACHABLE WHERE INTENDED: all 9 `race_specific` rows name "pace" in their own voice, so
    //     the word test suppressed the note on every row it was written for. Structurally, always.
    //   · REDUNDANT WHERE IT WOULD HAVE BEEN RIGHT: of 849 peak race_specific sessions, 452 already
    //     carry §22's synthesised "{Distance}-pace work. Target …" and the other 397 carry a
    //     catalogue voice that states it in words ("Final third at HM goal pace").
    //
    // A WORD IN THE COPY IS NOT THE PRESCRIPTION. This is the third recorded instance of the
    // `label.includes('pace')` class — INV-PLAN-RACE-SPECIFIC-EXPOSURE was moved off it, and its
    // own sibling thirty lines away kept it until a real trial user's plan shipped wrong. §33 is
    // satisfied by the two branches above, which synthesise a voice that matches the prescription.
    // Gate: `peakNotePaceClaim.test.ts` — no coach note may state a pace the session does not run.
  }

  // §1/Q2 — first genuine threshold session of the plan gets the controlled-effort
  // cue. Keyed on the structural catalogue category (never a label — INV-CLASS);
  // skipped for vo2max, goal-pace overrides and deload weeks, where the
  // "say a short sentence" test doesn't describe the prescribed effort. Pushed
  // before truncation so it respects the 3-note cap like any other note.
  // SC-02 — a repurposed aerobic row is now labelled and prescribed as
  // threshold work, so it is eligible for the cue. Without this, a 5K/10K plan
  // — where EVERY build-phase quality session is a repurposed aerobic row —
  // would never receive the §1/Q2 cue at all, which is the one note that names
  // the grey zone the whole product exists to keep runners out of.
  if (cueCtx && !cueCtx.thresholdCuePlaced
      && (catalogueRow?.category === 'threshold' || rowRepurposedAsQuality)
      && !isVo2max && !useGoalPace && !isDeload) {
    notes.push(CONTROLLED_THRESHOLD_CUE)
    cueCtx.thresholdCuePlaced = true
  }

  const coach_notes = notes.length === 0 ? undefined
    : notes.length === 1 ? [notes[0]] as [string]
    : notes.length === 2 ? [notes[0], notes[1]] as [string, string]
    : [notes[0], notes[1], notes[2]] as [string, string, string]

  // SC-08 vo2max, generalised 2026-09-03 — a scaled paced-rep session is
  // STRUCTURE-DRIVEN: its size is the rep structure's own length (work +
  // recovery), converted to distance via the WORK STEP'S OWN pace — NOT
  // always I-pace (that was the bug this generalisation fixes: a threshold
  // session's estimated distance was inflated by converting through VO2max
  // pace), and NOT weekly × 18%. The freed/added volume vs the sizing
  // estimate is reconciled by the § 4 easy re-derivation in
  // buildWeekSessions (which reads actual placed volume). This is what
  // decouples the dose from weekly volume at both ends; the legacy km-cap
  // becomes a harmless estimate bound.
  // progressive_tempo has no single work pace to size against (its three
  // steps span E → Z2-Z3 → T) — `minPerKm` above is already this session's
  // own headline prescription pace (quality pace, the same number paceTarget
  // shows), so reusing it here keeps the distance estimate honest against
  // what the runner is actually told to run.
  // §40b Amendment 5 (2026-12-13) supersedes Amendment 2's "leave distance alone": an effort-governed session's
  // distance is now its structure's moving time at easy pace (the `effortPlan` arm below), because the volume-share
  // value it used to carry stated distances the session could not cover (2,649 of 9,088 hill sessions). Amendment 2's
  // worry, a slow runner's 45s variant at 4.5 km, stands as a 47-minute session and meets §9's floor by its MINUTES
  // (§9 Amendment, QUALITY_FLOOR_MINS), which is why no km floor is applied here.
  // §8 Amendment (Coaching Board 2026-09-04) — SEGMENT-PRICED distance.
  //
  // These three branches used to divide the WHOLE session duration by the WORK
  // pace, so a 15-minute warm-up and a 4.5-minute cool-down were priced at
  // threshold or VO2max pace. Measured overstatement: 5K 25.7%, 10K 23.5%,
  // HM 11.4%, MAR 19.1%; worst single sessions "stated 10km vs ~6.9km" and
  // "stated 16.5km vs ~9.3km". A card read 10 km while its own displayed steps
  // summed to 8.4.
  //
  // Same reasoning as §40b Amendment 2 earlier the same day: a runner plans
  // against the number, and `weekly_km` sums these — so the inflation landed
  // specifically on the hard component, which is the one every ratio is
  // measured against (Willy). McMillan: "the plan said 45 km, they ran 38."
  //
  // The freed distance is NOT lost and is NOT returned to quality (board
  // amendment, unanimous across McMillan/Willy/Sims). It flows to easy runs via
  // the §9 re-derivation in `buildWeekSessions` — which sums the ACTUAL placed
  // distances, so a smaller quality session automatically enlarges the easy
  // ones. VOL-SHORTFALL-01 proved that path preserves total weekly volume.
  //
  // `durationForMainSet(mainMins) - mainMins` IS the warm-up plus cool-down —
  // taken by subtraction rather than re-splitting, so the two cannot round apart.
  // The main-set minutes of whichever structure-driven shape this session is —
  // null for a session with no resolved structure, which keeps the legacy
  // distance/pace derivation. Named once so the distance and the duration below
  // cannot disagree about which shape they are describing.
  const structuredMainMins: number | null =
    repPlan?.mainMins ?? progTempoPlan?.mainMins ?? contTempoPlan?.mainMins
    ?? fixedShape?.mainMins ?? effortPlan?.mainMins ?? null

  const segmentPricedKm = (mainMins: number, workPaceMinPerKm: number): number =>
    segmentPricedDistance(mainMins, workPaceMinPerKm, pace.minPerKmEasy)
  const effectiveDistKm = repPlan
    ? segmentPricedKm(repPlan.mainMins, repPlan.workPaceMinPerKm)
    : progTempoPlan
      ? segmentPricedKm(progTempoPlan.mainMins, minPerKm)
      : contTempoPlan
        // tempo_continuous is a single T-anchored pace throughout, and
        // `minPerKm` here is already T-pace (quality pace) in this branch —
        // exact, not an approximation like progTempoPlan's multi-pace case.
        ? segmentPricedKm(contTempoPlan.mainMins, minPerKm)
        : fixedShape
          // Every rung is T-anchored (pyramidPlan asserts it), so one work pace
          // prices the whole main set exactly, as tempo_continuous does.
          ? segmentPricedKm(fixedShape.mainMins, fixedShape.workPaceMinPerKm)
          : effortPlan
            // §40b Am. 5 (S9-QUALITY-FLOOR-REACH-01, Coaching Board 2026-11-20, option B): an effort-governed session's
            // distance is its own structure's MOVING time (standing recovery covers no ground) at easy pace. Before
            // this it was the week's quality budget, lifted to the 5 km floor, and 29.5% of hill sessions stated a
            // distance their own duration could not cover even at easy pace. An estimate, never a target (§40b).
            ? (durationForMainSet(effortPlan.mainMins) - effortPlan.standingMins) / pace.minPerKmEasy
            : distKm
  const rounded = roundDistance(effectiveDistKm)

  // CLASSIFY-STIMULUS-01 — stamp the stimulus from the trusted generator label
  // now, while it is canonical, so the AI enricher rewriting the name later can
  // never reclassify this session. `label`/`zone` here already reflect every
  // prescription decision above (the §22 goal-pace rename → "…-pace …", the
  // effort-governed hill, the aerobic-repurposed threshold), so the label read is
  // correct at this instant — it is only UNtrustworthy post-enrich, which is
  // exactly what the stamp defends against. classifyStimulus with no stamp on the
  // input runs its label heuristic; we freeze that answer onto the session.
  // §83 Amendment (GOALPACE-5K-01): goal-paced work is race-pace by CONSTRUCTION. Its zone now follows
  // its pace, and a 5K goal pace reads as an interval zone, which the label heuristic would call
  // vo2max; the prescription decision is the authority, not the label or the zone.
  // STIMULUS-FROM-CATALOGUE-01 — the row's category only when the label says nothing (four threshold rows).
  const stimulus = (useGoalPace && goalCenterMins != null) ? 'race_pace' as const
    // ZONE-STRING-CLASSIFIER-01 — `catalogue_id` is passed so `classifyStimulus` can read the
    // row rather than the zone string. This is the PRODUCER of the stamp every consumer then
    // trusts, so a zone-derived answer here poisons all of them at once.
    : classifyStimulus({ label, zone, catalogue_id: catalogueRow?.id })
  return {
    id: `w${weekN}-${day}`,
    type: 'quality', label, detail: null,
    ...(stimulus ? { stimulus } : {}),
    ...(metric === 'distance' ? { distance_km: rounded } : {}),
    // §40b Amendment 2 — an effort-governed session's duration comes from its own
    // STRUCTURE, not from distance ÷ pace. The two disagree by construction here:
    // the standing recovery is real time that covers no distance, so a
    // distance-derived duration can never contain it. Every other branch keeps the
    // distance-derived value, where distance and duration are two views of one
    // number and `rounded` is the honest source.
    // §8 Amendment (2026-09-04) — a structured session's DURATION comes from its
    // own structure, never from distance / pace.
    //
    // Distance and duration used to be two views of one number: total duration
    // divided by work pace. That made them consistent and both wrong. Segment-
    // pricing the distance (above) then dragged the duration down with it — a
    // 4 x 5 min session reading 41 minutes instead of 46 — which is precisely the
    // defect §40b Amendment 2 fixed for effort-governed rows earlier the same day.
    //
    // The two are now derived independently and correctly: duration from the rep
    // structure, distance from each segment priced at the pace it is run.
    duration_mins: structuredMainMins != null
      ? Math.round(durationForMainSet(structuredMainMins))
      : dur(rounded, minPerKm),
    primary_metric: metric,
    ...(zone ? { zone } : {}),
    // §40b Am.4 — an effort-governed session carries NO HR band. Omitted, not empty:
    // `hrBandFor` reads a non-string as "never had one" and leaves it alone.
    ...(hrTarget ? { hr_target: hrTarget } : {}),
    // SC-09 — an effort-governed session carries NO pace target. The absence is
    // the prescription, not a missing value.
    ...(paceTarget ? { pace_target: paceTarget } : {}),
    rpe_target: effortRpe ?? (isDeload ? 6 : 7),
    ...(coach_notes ? { coach_notes } : {}),
    // SC-08a — stamp the row's identity. The schema now permits it, and the
    // "future" this comment waited for had a live cost: 31% of quality sessions
    // showed the runner no rep structure, because the display re-joined by
    // LABEL and §22 renames race-pace sessions.
    ...(catalogueRow ? { catalogue_id: catalogueRow.id } : {}),
    // SC-08b — for a v2 row, resolve the shape into THIS runner's concrete set.
    // v1 rows produce nothing here and keep v1 semantics forever (D-03), so
    // this is inert until a v2 row exists.
    ...(derivedSet ? { derived_set: derivedSet } : {}),
  }
}
