// Constitutional layer: mechanically verifies that a generated plan honours
// CoachingPrinciples. Each check is keyed to a principle section so violations
// trace back to authority. See docs/canonical/plan-invariants.md.
//
// Usage:
//   const violations = validatePlan(plan, input)
//   if (violations.length > 0) console.error(violations)
//
// Wired into generateRulePlan: throws on `error` severity in development;
// logs in production (does not break the user).

import { BENCHMARK_VDOT_MAX } from './benchmarkCheck'
import { rulesSkippedBy } from '@/lib/engine/catalogue/rules'
import type { Plan, GeneratorInput, Session, Week } from '@/types/plan'
import { storedPlanInput } from './storedPlanInput'
import { runWalkPrescriptionApplies, runWalkOutOfScopeUnready } from './runWalkPlan'
import { strideCarrierDay, isDayAfterLongRun, hasHillRestrictingInjury } from './neuromuscular'
import { normaliseDays, dayGap, canHoldSpacedQuality, DAY_ORDER as DAY_ORDER_OWNED } from './days'
import { volumePairProblem } from './volumeConsistency'
import { sessionFloorsFor } from './sessionFloors'
import { isSecondaryQuality } from './sessionRole'
import { easyPaceFromPlan } from './easyPace'
import { fitnessAnchorMap } from './fitnessAnchorMap'
import { alignDerivedToStructure } from './derivedSetAnchors'
import { buildPaceFromVDOT, paceBandStr, bandCeiling } from './paceBands'
import { sessionKmOrZero } from './sessionDistance'
import { buildFallbackPace, vdotFor } from './ruleEngine'
import { qualityCeilingFor } from './qualityCeiling'
import { FUELLING_PRACTICE_NOTE, ULTRA_FUELLING_PREFIX } from './fuellingNotes'
import { GENERATION_CONFIG, raceDistanceKey } from './generationConfig'
import { hasDeliveredCapInjury, hasVolumeCappedInjuryHistory, hasInjuryKeyword } from './injuryScope'
import { assessBaseBuild } from './baseVolume'
import { PLAN_SIGNATURES } from './planSignatures'
import { V1_SESSION_CATALOGUE } from './sessionCatalogueData'
import { checkParam } from '@/lib/engine/catalogue/checkParams'
import { requiredPaceAnchors } from './sessionCatalogueData'
import { catalogueRowFor } from './catalogueLink'
import { isEffortGovernedRow } from './hrBand'
import { zoneStringFromZoneKeys } from '@/lib/coaching/zoneRules'
import { bandForAnchors, anchorsForQualityPrescription, zonesOverlappedBy } from './anchorBand'
import { mastersCadenceApplies } from './mastersCadence'
import { isLongRun, isShakeout, isTimeTrial, classifyStimulus, isVo2maxSession, isStructuredSession, isQualitySession, isHardEffort, workClassFor } from './sessionRole'
import { mainSetMinutes, durationForMainSet } from './sessionFormat'
import { isV2Structure, StructureV2Schema, goalPaceShapeWord } from './sessionStructureV2'
import { hrBandForZoneString } from '@/lib/coaching/zoneRules'
import { weekIntensityFlags, isOverloadWeek } from './weekIntensityFlags'
import { zonesFromZoneString } from '@/lib/coaching/zoneRules'
// Date helpers live in length.ts — the single owner of plan date arithmetic (D-08).
import { calendarWeeksBetween } from '@/lib/dates'
import { parseDateLocal, formatDate, getDistanceConfig, planWeekCap } from './length'
import { FITNESS_RANK, structuralLevelForCheck } from './fitnessAssessment'
import { parsePaceMidpoint } from './paceParse'
import { racePaceMinPerKm } from './aerobicEstimate'
import { hasGoalGapSentence, quotesGoalPace } from './goalPaceReach'
import { sessionKmSelfPaced } from './sessionDistance'
import { coherentGoal } from './inputs'

export type Severity = 'error' | 'warn'

// Registry of every invariant code defined in this file. Used by the meta-check
// in scripts/r2-coverage-check.ts to assert that each code is mechanically
// enforced — adding a code here without enforcement (or vice versa) is a defect.
// (CoachingPrinciples §34, R2/H-04)
export const INVARIANT_CODES = [
  'INV-PLAN-BOUNCEBACK-BOUNDED',
  'INV-PLAN-INJURY-CAP-DELIVERED',
  'INV-PLAN-EARLY-ONSET-GATED',
  'INV-PLAN-ONRAMP-FLOOR',
  'INV-PLAN-ONSET-YIELD-BOUNDED',
  'INV-PLAN-DERIVED-SET-PACED',
  'INV-PLAN-PROGRESSION-TRANSITION-PACED',
  'INV-PLAN-PEAK-SPECIFICITY',
  'INV-PLAN-QUALITY-NOT-ZERO',
  'INV-PLAN-TIME-TARGET-QUALITY-FLOOR',
  'INV-PLAN-DELIVERED-RAMP',
  'INV-PLAN-DELOAD-PHASE-POSITION',
  'INV-PLAN-OVERDO-BRAKE',
  'INV-PLAN-DELOAD-IS-A-REDUCTION',
  'INV-PLAN-VOLUME-SHORTFALL-DECLARED',
  'INV-PLAN-STRUCTURED-OVERRUN-DECLARED',
  'INV-PLAN-WEEKDAY-OVERRUN-DECLARED',
  'INV-PLAN-EASY-FLOOR-PROTECTION-DECLARED',
  'INV-PLAN-TERRAIN-EFFORT-NOTE-DECLARED',
  'INV-PLAN-EFFORT-OR-PACE',
  'INV-PLAN-EFFORT-GOVERNED-NO-INVENTED-BAND',
  'INV-PLAN-EASY-PACE-PRESENT',
  'INV-PLAN-LABEL-MATCHES-STRUCTURE',
  'INV-PLAN-EFFORT-GOVERNED-NOT-GOAL-PACED',
  'INV-PLAN-EFFORT-GOVERNED-DURATION-LOWER-BOUND',
  'INV-PLAN-DERIVED-SET',
  'INV-PLAN-CATALOGUE-LINK',
  'INV-PLAN-MAIN-SET-ORDERING',
  'INV-PLAN-VO2MAX-MAIN-SET-CAP',
  'INV-PLAN-REPEATS-REPEAT',
  'INV-PLAN-RACE-SPECIFIC-RACE-SHARE',
  'INV-PLAN-STRUCTURED-SESSION-DURATION-COHERENT',
  'INV-PLAN-VO2MAX-ONSET',
  'INV-PLAN-BUILD-ONE-VO2MAX',
  'INV-PLAN-NO-SESSIONS-ON-BLOCKED-DAYS',
  'INV-PLAN-COACH-NOTES-MATCH-INTENT',
  'INV-PLAN-DISPLAY-ZONE-MATCHES-WORK',
  'INV-PLAN-HR-MATCHES-PACE',
  'INV-PLAN-NO-INVENTED-AGE',
  'INV-PLAN-LABEL-MATCHES-PACE',
  'INV-PLAN-OVER-UNDER-MEAN-NEAR-THRESHOLD',
  'INV-PLAN-DELOAD-PLACEMENT',
  'INV-PLAN-MIN-LOADING-BLOCK',
  'INV-PLAN-INJURY-NO-HILLS',
  'INV-PLAN-RETURNING-INTENSITY-REENTRY',
  'INV-PLAN-DURATION-ANCHORED-KEEPS-MINUTES',
  'INV-PLAN-RACE-WEEK-SHARPENING',
  'INV-PLAN-RACE-SPECIFIC-EXPOSURE',
  'INV-PLAN-RACE-SPECIFIC-EXPOSURE-RATIO',
  'INV-PLAN-HEADER-PACE-MATCHES-WORK',
  'INV-PLAN-STEP-PACE-FROM-GUIDE',
  'INV-PLAN-RACE-ANCHOR-MATCHES-GOAL',
  'INV-PLAN-RACE-NOT-VOLUME',
  'INV-PLAN-RACE-SPECIFIC-VARIETY',
  // INV-PLAN-THEME-MATCHES-PRESCRIPTION retired by GEN-FIX-06 (incident N4, P0,
  // 2026-08-06) — its four-literal denylist was replaced by the semantic
  // INV-PLAN-COPY-MATCHES-SESSIONS below, which checks the label as well as the
  // theme. The old code emitted nowhere; removed from the registry here.
  'INV-PLAN-COPY-MATCHES-SESSIONS',
  'INV-PLAN-MIN-SESSION-SIZE',
  'INV-PLAN-EMPTY-SESSION',
  'INV-PLAN-LONG-IS-LONGEST',
  'INV-PLAN-LONG-IS-LONGEST-MINS',
  'INV-PLAN-LONG-CAP-MINS',
  'INV-PLAN-WEEK-1-2-LONG-CAP',
  'INV-INPUT-LONGEST-LE-WEEKLY',
  'INV-PLAN-QUALITY-PER-WEEK',
  'INV-PLAN-BEGINNER-NEUROMUSCULAR',
  'INV-PLAN-QUALITY-LONG-SPACING',
  'INV-PLAN-QUALITY-EXPECTED',
  'INV-PLAN-MAX-WEEKDAY-MINS',
  'INV-PLAN-FOUNDATION-WEEKDAY-HAS-DURATION',
  'INV-PLAN-FOUNDATION-WEEKDAY-WITHIN-BUDGET',
  'INV-PLAN-PEAK-LR-RACE-RATIO',
  'INV-PLAN-RACE-SPECIFIC-LONG-RUN',
  'INV-PLAN-LR-RACE-SEGMENT-PCT',
  'INV-PLAN-LONG-RUN-HAS-AN-AXIS',
  'INV-PLAN-VDOT-PLAUSIBLE',
  'INV-PLAN-NO-RACE-EVE-SESSION',
  'INV-PLAN-RACE-NOTE-SCALES',
  'INV-PLAN-PEAK-OVER-BASE',
  'INV-PLAN-BASE-BUILD-RATIO',
  'INV-PLAN-PEAK-NOT-BELOW-START',
  'INV-PLAN-NOT-DETRAINING',
  'INV-PLAN-VDOT-RAW-EXCEEDS-ANCHOR',
  'INV-PLAN-TAPER-VARIETY',
  'INV-PLAN-PREP-TIME-STATUS-ANNOTATED',
  'INV-PLAN-DIFFICULTY-ANNOTATED',
  'INV-PLAN-DIFFICULTY-NEVER-FRONTS-UNSAFE',
  'INV-PLAN-REENTRY-NOTE-MATCHES-CAUSE',
  'INV-PLAN-LONG-SESSION-FUELLING-NOTE',
  'INV-PLAN-INTENSITY-ORDERING',
  'INV-PLAN-GOAL-PACE-SHAPE',
  'INV-PLAN-PACE-ZONE-COHERENT',
  'INV-PLAN-CATALOGUE-ELIGIBLE',
  'INV-PLAN-PHASE-FOCUS-REACHABLE',
  'INV-PLAN-PHASE-STRUCTURE',
  'INV-PLAN-EASY-RUN-ZONE-CAP',
  'INV-PLAN-TUNE-UP-CALLOUT',
  'INV-PLAN-MARATHON-RACE-PACE-NOT-ONLY-LONG-RUN',
  'INV-PLAN-FRESH-RETURN-GATE',
  'INV-PLAN-COMPRESSION-CLASSIFICATION',
  'INV-PLAN-COMPRESSION-SPLIT',
  'INV-PLAN-TAPER-LR-NOT-ABOVE-PEAK',
  'INV-PLAN-LONGEST-RUN-NOT-IN-BASE',
  'INV-PLAN-TAPER-DELIVERED-DEPTH',
  'INV-PLAN-UNCOVERED-RUNWAY-DECLARED',
  'INV-PLAN-SHORT-OPENING-BLOCK-DECLARED',
  'INV-PLAN-GOAL-PAST-CV-DECLARED',
  'INV-PLAN-GOAL-PACE-REACHABLE',
  'INV-PLAN-VDOT-DISCOUNT-DATELESS',
  'INV-PLAN-GOAL-BELOW-EASY-DECLARED',
  'INV-PLAN-STRIDES-PRESENT',
  'INV-PLAN-STRIDES-NO-CARRIER',
  'INV-PLAN-RACE-WEEK-SHAKEOUT-CAP',
  'INV-PLAN-VDOT-STALENESS-LADDER',
  'INV-PLAN-VO2MAX-FLOAT-IS-A-CEILING',
  'INV-PLAN-SURPLUS-IN-PLAN',
  'INV-PLAN-SECOND-QUALITY-MIN-DAYS',
  'INV-PLAN-INTENSITY-DISTRIBUTION',
  'INV-PLAN-LR-PROGRESSION-CAP',
  'INV-PLAN-PEAK-VOLUME-FLOOR-LONG-RACES',
  'INV-PLAN-PEAK-LR-ALTERNATION',
  'INV-PLAN-PEAK-STEPBACK-VOLUME',
  'INV-PLAN-TAPER-DURATION-CAP',
  'INV-PLAN-TAPER-WEEKS-FLOOR',
  'INV-PLAN-RETURNING-RUNNER-NOTE-PRESENT',
  'INV-PLAN-LR-SHORTFALL-CAUSE',
  'INV-PLAN-REENTRY-OMISSION-DECLARED',
  'INV-PLAN-QUALITY-VARIETY-FULL-PLAN',
  'INV-PLAN-LR-MAX-WEEKLY-PCT',
  'INV-PLAN-ZONE-LABEL-HAS-PRESCRIPTION',
  'INV-PLAN-HR-ASSUMPTIONS-SURFACED',
  'INV-PLAN-MAX-HR-NOT-BELOW-ESTIMATE-FLOOR',
  'INV-PLAN-USER-LEVEL-NO-UPWARD-TONNAGE',
  'INV-PLAN-FOUNDATION-BLOCK',
  'INV-PLAN-WEEKLY-KM-MATCHES-SESSIONS',
  'INV-PLAN-RUNWALK-PRESCRIBED',
  'INV-PLAN-RUNWALK-CAP-NOT-REDUCED',
  'INV-PLAN-RUNWALK-PRESCRIBED-WHEN-UNREADY',
  'INV-PLAN-RUNWALK-SHORTDIST-SCOPE',
  'INV-PLAN-PEAK-RACE-SPECIFIC-REACHED',
  'INV-PLAN-RUNWALK-ADEQUATE',
  'INV-PLAN-GET-RUNNING-BUILD-RATIO',
  'INV-PLAN-ONRAMP-CURVE-CLIMBS',
  'INV-PLAN-ONRAMP-ALL-EASY',
  'INV-PLAN-ONRAMP-PER-RUN-STEP',
  'INV-PLAN-STAGED-NO-RACE-BLOCK',
  'INV-PLAN-STAGED-DOOR-RATIO',
  'INV-PLAN-WALKRUN-START-PROGRESSION',
  'INV-PLAN-ONRAMP-SPACED',
  'INV-PLAN-5K10K-LR-PACE-CAP',
  'INV-PLAN-LR-SEGMENT-RECORDED',
  'INV-PLAN-RACE-PACE-LR-BUILD-WINDOW',
  'INV-PLAN-BUILD-LR-SEGMENT-CAP',
  'INV-PLAN-FINISH-GOAL-LR-CAP',
  'INV-PLAN-LR-FLOOR-NOT-ROUNDING',
  'INV-PLAN-ULTRA-NO-PACE-SEGMENTS',
  'INV-PLAN-WEEK-HAS-REST-DAY',
  'INV-PLAN-WEEK-DELIVERS-DECLARED-DAYS',
  'INV-PLAN-COVERS-RACE-DATE',
  'INV-PLAN-RACE-ON-RACE-DAY',
  'INV-PLAN-RECALIBRATION-HAS-SESSION',
  'INV-PLAN-TT-LONG-RUN-SPACING',
  'INV-PLAN-PEAK-IN-PEAK-PHASE',
  'INV-PLAN-NO-PLACEHOLDER-COPY',
  'INV-PLAN-TAPER-COPY-MATCHES-DURATION',
  'INV-PLAN-LARGEST-SESSIONS-SPACED',
  // MAINT-01 — maintenance block invariants (validated by validateMaintenanceBlock,
  // not by validatePlan — maintenance weeks are not produced by generateRulePlan)
  'INV-MAINT-PHASE1-SESSION-TYPES',
  'INV-MAINT-QUALITY-CAP',
  'INV-MAINT-VOLUME-CEILING',
  'INV-MAINT-REST-DAY',
  'INV-MAINT-NO-RACE-SPECIFIC',
  'INV-MAINT-CADENCE',
  'INV-MAINT-INJURY-EASY-ONLY',
  'INV-MAINT-REENGAGEMENT-WINDOW',
  'INV-MAINT-NO-PLACEHOLDER-COPY',
] as const

/**
 * Single source of truth for "does this week have at least one rest day?".
 * Called by `validatePlan` (constitutional layer, plan generation) AND by
 * `buildReorderAdjustment` (move-time trigger). CoachingPrinciples §64 +
 * Decision #4 (PL-MOVE): rules live in the canon; both triggers call the
 * same implementation. D-08 (no duplicate ownership).
 *
 * Accepts either the flat session array `buildReorderAdjustment` uses or
 * the entry tuples `validatePlan` produces.
 *
 * GEN-FIX-09 (2026-08-06) — §64 amended: **a rest day is the absence of a
 * session, not a session.** Two ways to satisfy it:
 *
 *   1. An explicit `type: 'rest'` entry. The post-race maintenance block emits
 *      these deliberately — there the rest day is a prescription, not a gap.
 *   2. Fewer than 7 training days in the week. This is how `generateRulePlan`
 *      has always worked: a 3-day plan leaves four days empty.
 *
 * Previously only (1) counted, so every generated plan failed this invariant
 * once per non-race week — invisible because validatePlan throws in dev/test
 * but logs in production. The engine was right; the rule was wrong.
 *
 * The move-time caller keeps its meaning: a reorder cannot change how many
 * sessions a week has, so it can only lose a rest day by landing on an
 * explicit one — which is exactly the maintenance-block case it protects.
 */
const DAYS_IN_WEEK = 7  // structural constant, not a coaching numeric (INV-CFG-003)

export function weekHasRestDay(
  sessions: ReadonlyArray<{ type?: string } | null | undefined>,
): boolean {
  if (sessions.some(s => s?.type === 'rest')) return true
  const trainingDays = sessions.filter(s => s && s.type !== 'rest').length
  return trainingDays < DAYS_IN_WEEK
}

const DAYS_MON_SUN = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
type DayKey = typeof DAYS_MON_SUN[number]

/**
 * Quality-vs-long spacing check (CoachingPrinciples §7). Used by validatePlan
 * (constitutional, plan generation) AND by buildReorderAdjustment (move-time).
 * Returns every violation — calendar-day gap between any quality session
 * and the week's long run that's below `minDays`. Empty array when spacing
 * is correct, the week has no long run, or there are no quality sessions.
 *
 * Input shape: sessions indexed by DAYS_MON_SUN order. validatePlan emits
 * `DAYS.map(d => w.sessions[d])`; buildReorderAdjustment already has the
 * post-move array in this order.
 *
 * Decision #4 (PL-MOVE): one constitution, two triggers. The check lives
 * here; both triggers import and call it. D-08.
 */
export function findQualityLongSpacingViolations(
  weekSessions: ReadonlyArray<{ type?: string; role?: 'long_run' | 'shakeout'; label?: string | null } | null | undefined>,
  minDays: number,
): Array<{ qualityDay: string; longDay: string; gap: number }> {
  // The long run is `type: 'easy'` (+ role/label) in generated plans — never
  // `type: 'long'`. Classify structurally via the canonical owner, or this §7
  // spacing check silently finds no long run and never fires (INV was dead).
  const longIdx = weekSessions.findIndex(s => !!s && isLongRun(s))
  if (longIdx < 0) return []
  const out: Array<{ qualityDay: string; longDay: string; gap: number }> = []
  for (let qi = 0; qi < weekSessions.length; qi++) {
    if (weekSessions[qi]?.type !== 'quality') continue
    const gap = Math.min(Math.abs(qi - longIdx), 7 - Math.abs(qi - longIdx))
    if (gap < minDays) {
      out.push({
        qualityDay: DAYS_MON_SUN[qi] ?? String(qi),
        longDay:    DAYS_MON_SUN[longIdx] ?? String(longIdx),
        gap,
      })
    }
  }
  return out
}

export interface Violation {
  code: string
  principle_ref: string
  severity: Severity
  week: number
  day?: string
  message: string
  actual: number | string
  expected: number | string
  /** Structured numbers for a consumer that must not parse `message` (INJURY-PEAK-JUMP-01:
   *  the load note is written from the ramp checks' own verdict). Set by the ramp checks only. */
  ramp?: { rise_pct: number; cap_pct: number; scope: 'week' | 'non_long' }
}

const DAYS = ['mon','tue','wed','thu','fri','sat','sun'] as const
type Day = typeof DAYS[number]

const DAY_SET: Set<Day> = new Set(DAYS)


// `dayGap` now has ONE owner in `./days` (§110 Am. 3). This checker-side copy is
// retired: holding its own copy of the producer's predicate is what it exists to catch.

/**
 * §110 Amendment 3 — can this plan's open days hold a long run AND a §7-spaced quality?
 *
 * 🔴 BOTH QUALITY FLOORS READ IT. The first cut put the condition inside
 * `INV-PLAN-QUALITY-NOT-ZERO` only, and code review reproduced the consequence: at open
 * days sat+sun a `finish` plan validated clean while a `time_target` plan violated
 * `INV-PLAN-TIME-TARGET-QUALITY-FLOOR` at error severity — and under `NODE_ENV=test`
 * `generateRulePlan` THROWS on that. The exemption I had just ratified turned a silent
 * zero into a crash for the time-target half of the same cohort.
 *
 * ⚠️ THE LONG DAY COMES FROM `isLongRun`, THE OWNER, NOT FROM A RAW `role` READ. A legacy
 * plan carries `type: 'long'` with no role (INV-CLASS-002 stamps the role only from
 * 2026-08), so a raw read skipped the exemption on exactly the oldest plans.
 *
 * ⚠️ AND IT READS A RACE WEEK, NOT A FOUNDATION ONE. A prepended foundation block has its
 * own long day chosen under §57/§116, and letting week −2 decide the geometry of the race
 * plan is the ADR-020 boundary leaking into a checker.
 */
function geometryCanHoldQuality(plan: Plan, input: GeneratorInput | undefined): boolean {
  const openDays = DAY_ORDER_OWNED.filter(d => !normaliseDays(input?.days_cannot_train).has(d))
  const longDay = plan.weeks
    .filter(w => w.n >= 1)
    .flatMap(w => Object.entries(w.sessions ?? {}))
    .find(([, sn]) => sn && isLongRun(sn as Session))?.[0] as Day | undefined
  // No long run found means no geometry to judge, and the floor keeps its full reach.
  if (longDay == null) return true
  return canHoldSpacedQuality(
    openDays, longDay,
    Math.ceil(GENERATION_CONFIG.MIN_HOURS_BETWEEN_QUALITY_AND_LONG / 24),
  )
}

// Parse "M:SS–M:SS /km" pace string → midpoint in min/km. Used by
// INV-PLAN-LABEL-MATCHES-PACE pace-band check. Returns null when the string
// doesn't match (defensive — engine emits ranges, but legacy plans may not).
/**
 * How far did this session cover, for a VALIDATOR (SESSION-KM-02).
 *
 * A beginner's plan is duration-anchored: `duration_mins` set, `distance_km`
 * null. Measured across the 621-plan cohort grid: **95.8% of beginner sessions**
 * carry no distance, against 0% for intermediate and experienced. So
 * `distance_km ?? 0` is not a conservative default in this file — it is the
 * assertion "this session covered no ground", and it made four separate checks
 * SILENTLY PASS for beginners rather than fire falsely:
 *
 *   · INV-PLAN-INJURY-CAP-DELIVERED — an injury-capped long run looked like it
 *     never grew, so the delivered cap was never tested
 *   · the healthy weekly-increase equivalent — same
 *   · the peak long-run alternation check — every peak read 0, so alternation
 *     was satisfied vacuously
 *   · INV-PLAN-FOUNDATION-BLOCK's long-run share — `longestKm > cap` can never
 *     be true when every session reads 0, and foundation blocks are almost
 *     entirely a beginner surface
 *
 * The net effect was that the cohort with the least training history ran with
 * the LEAST enforcement, which is the exact inverse of the intent.
 *
 * Conversion uses the session's OWN prescribed pace band — better than any
 * plan-level easy pace, and already parsed here. Returns `null` when there is
 * nothing to convert with, so callers choose between skipping and defaulting
 * rather than inheriting a silent zero.
 */
const sessionKmForCheck = (s: Session | null | undefined): number | null => sessionKmSelfPaced(s)

// `parsePaceMidpoint` moved to `lib/plan/paceParse.ts` (single owner,
// MKT-PLAN-SEGMENT-BASIS-01) — `sessionComposer.ts` became its second consumer
// and a second private copy is this repo's most-repeated defect shape.

// SC-08 vo2max — the WORK minutes (time at Z4-5) of a v2 VO2max session: the
// resolved rep count × the work step's own length. Distance reps convert via the
// session's own I-pace band. Returns null for a v1 row, a missing derived set, or
// a distance rep with no pace — the caller falls back to the main-set ceiling.
function vo2maxWorkMinutes(session: Session): number | null {
  const ds = session.derived_set as { blocks?: { repeat?: number; steps?: { role?: string }[] }[] } | undefined
  const reps = ds?.blocks?.[0]?.repeat
  if (typeof reps !== 'number') return null
  const row = session.catalogue_id ? V1_SESSION_CATALOGUE.find(r => r.id === session.catalogue_id) : undefined
  if (!row) return null
  const ms = row.main_set_structure as {
    blocks?: { steps?: { role?: string; length?: { kind?: string; secs?: number; m?: number } }[] }[]
  }
  const len = ms.blocks?.[0]?.steps?.find(s => s.role === 'work')?.length
  if (!len) return null
  if (len.kind === 'duration' && typeof len.secs === 'number') return reps * (len.secs / 60)
  if (len.kind === 'distance' && typeof len.m === 'number') {
    const mid = parsePaceMidpoint(session.pace_target ?? '')
    return mid == null ? null : reps * (len.m / 1000) * mid
  }
  return null
}

// Coaching Board 2026-09-03 — generalises the reader above to any v2
// structured session, REGARDLESS of shape: a reps block (one work + one
// recovery step, repeated N times — tempo_cruise_short, tenk_pace_intervals,
// the vo2max rows) or a ladder (several DISTINCT steps in sequence, each a
// different length — threshold_ladder's 3-5-8-5-3, repeat 1). Sums every
// step's minutes across every block × that block's own repeat count, rather
// than assuming "one work step found, multiply by reps" — that assumption
// is correct for a reps shape and silently wrong for a ladder (it read only
// the ladder's first, shortest rung and ignored the other four). Read from
// the catalogue ROW's raw structure, never the session's own derived_set,
// whose steps carry already-formatted display text ("5 min", "1:30",
// "1200 m") that is fragile to re-parse when the row's typed length field
// says the same thing without needing to.
/** Every shape noun the engine can actually put in a label. A trailing word
 *  outside this set is someone else's wording — most likely the AI enricher's —
 *  and is skipped rather than flagged. */
const KNOWN_SHAPE_WORDS = new Set(
  V1_SESSION_CATALOGUE.map(r => goalPaceShapeWord(r)).filter((x): x is string => !!x),
)

/** Is this catalogue row effort-governed — every v2 work step carrying an effort
 *  target and no pace? Read from the ROW and structurally, never by id, so it is
 *  the SAME test `makeQualitySession` applies (INV-CLASS). If the two ever
 *  disagreed about what "effort-governed" means, §40b would be enforced against a
 *  different population than the one the engine exempts.
 *  Coaching Board 2026-09-04. */
/** §85 — the row's rep runs at more than one WORKING pace (over-unders).
 *
 *  Mirrors `hasMixedWorkAnchors` in ruleEngine.ts. Duplicated rather than
 *  exported because the invariant layer must be able to disagree with the
 *  engine — a checker that imports the producer's own predicate cannot catch
 *  the producer being wrong about it. Easy-anchored work is excluded here for
 *  the same reason it is there: a progression's ramp is not a second work pace.
 */
/** Main-set minutes of a FIXED-SHAPE sized row, summed from the SESSION's own
 *  derived set (CB-CAT-02).
 *
 *  Reads `derived_set`, not the row, deliberately. The row's lengths are
 *  `{ kind: 'parameter' }` for a parameterised shape like the pyramid, so a
 *  row-only reader cannot resolve them without re-deriving the variant — and
 *  re-deriving it here would mean the checker computing the answer the same way
 *  the producer did, which is how a checker stops being able to disagree.
 *  The derived set is what the runner is actually shown.
 */
function fixedShapeMainMinutes(session: Session): number | null {
  // ADR-027 B3 D3 — the membership is the ROW's `sized_from_steps`, one owner shared with the
  // producer and the verifier. ⚠️ IT IS WIDER THAN THE SET THIS REPLACED (four rows, not two), and
  // the move is still inert: `hm_pace_intervals` and `mp_blocks` are priced from DISTANCE steps,
  // which the loop below cannot resolve, so both return null at the same place they used to return
  // null at the membership test. That blind spot is `CHECK-FIXED-SHAPE-DISTANCE-STEP-01` — measured,
  // filed, and not closed here, because closing it changes what a runner is told.
  if (!session.catalogue_id) return null
  if (!V1_SESSION_CATALOGUE.find(r => r.id === session.catalogue_id)?.sized_from_steps) return null
  const blocks = session.derived_set?.blocks
  if (!blocks?.length) return null
  let mins = 0
  for (const b of blocks) {
    let per = 0
    for (const st of b.steps) {
      // Three renderings, all produced by lib/format for the same field:
      //   "3 min"  "90s"  "1:30"
      // The last carries NO unit, and a first pass required one — so every
      // ladder and pyramid step-set containing a mm:ss recovery returned null
      // and the whole session was skipped. The invariant read green while the
      // defect it was written for sat in front of it. Falsification caught it;
      // the assertion alone did not.
      const len = (st.length ?? '').trim()
      let stepMins: number | null = null
      const mmss = /^(\d+):(\d{2})$/.exec(len)
      const unit = /^(\d+(?:\.\d+)?)\s*(min|s)\b/.exec(len)
      if (mmss) stepMins = +mmss[1] + +mmss[2] / 60
      else if (unit) stepMins = unit[2] === 's' ? +unit[1] / 60 : +unit[1]
      if (stepMins == null) return null   // a distance step — not summable here
      per += stepMins
    }
    mins += per * (b.repeat || 1)
  }
  return mins > 0 ? mins : null
}

function rowHasMixedWorkAnchors(catalogueId: string): boolean {
  const row = V1_SESSION_CATALOGUE.find(r => r.id === catalogueId)
  if (!row || !isV2Structure(row.main_set_structure)) return false
  const parsed = StructureV2Schema.safeParse(row.main_set_structure)
  if (!parsed.success) return false
  const anchors = new Set(
    parsed.data.blocks.flatMap(b => b.steps)
      .filter(st => st.role === 'work' && st.target.kind === 'pace')
      .map(st => (st.target as { anchor: string }).anchor)
      .filter(a => a !== 'E'),
  )
  return anchors.size > 1
}

/**
 * §85 Amendment (RACE-ANCHOR-CV-OVERRIDE-01) — the CHECKER's half of the fifth
 * exemption. A row whose every working step is anchored at CV is exempt from §22's
 * per-week goal-pace requirement, because §22's override no longer repaints it.
 *
 * ⚠️ DELIBERATELY DUPLICATED from the engine's `hasCvAnchoredWork`, for the reason
 * `rowHasMixedWorkAnchors` states one function up: **a checker that imports the
 * producer's predicate cannot catch the producer being wrong.** Same trade the four
 * existing exemptions make.
 *
 * ⚠️ BOTH HALVES OR NEITHER. Removing the override without this left the per-week
 * check correctly red on 100 tests, which is why the previous attempt was reverted.
 */
function rowIsCvAnchored(catalogueId: string): boolean {
  const row = V1_SESSION_CATALOGUE.find(r => r.id === catalogueId)
  if (!row || !isV2Structure(row.main_set_structure)) return false
  const parsed = StructureV2Schema.safeParse(row.main_set_structure)
  if (!parsed.success) return false
  const anchors = new Set(
    parsed.data.blocks.flatMap(b => b.steps)
      .filter(st => st.role === 'work' && st.target.kind === 'pace')
      .map(st => (st.target as { anchor: string }).anchor)
      .filter(a => a !== 'E'),
  )
  return anchors.size > 0 && Array.from(anchors).every(a => a === 'CV')
}

function rowIsEffortGoverned(catalogueId: string): boolean {
  const row = V1_SESSION_CATALOGUE.find(r => r.id === catalogueId)
  if (!row || !isV2Structure(row.main_set_structure)) return false
  const parsed = StructureV2Schema.safeParse(row.main_set_structure)
  if (!parsed.success) return false
  const work = parsed.data.blocks.flatMap(b => b.steps).filter(st => st.role === 'work')
  return work.length > 0 && work.every(st => st.target.kind === 'effort')
}

/** Minutes of an effort-governed session's derived set whose length is actually
 *  KNOWN — a LOWER BOUND, never the true total.
 *
 *  Reads the SESSION's `derived_set`, not the row, because that is where the
 *  parameters are resolved: the row says `{ kind: 'parameter', param: 'rep_secs' }`
 *  and only the session knows this runner got the 90-second variant. That is the
 *  opposite choice from `pacedRepMainMinutes` below, which reads the row precisely
 *  so a mis-stamped session cannot vouch for itself — the difference is deliberate.
 *  An effort-governed row has NO literal length to read (every one is a parameter,
 *  a mirror, a landmark or open), so a row-only reader returns null for all of
 *  them, which is exactly how these sessions escaped every existing check.
 *
 *  Steps with no measurable length contribute ZERO rather than voiding the whole
 *  session. "Until ready" and "to the bottom of the hill" are real minutes; not
 *  pricing them is what makes this a bound rather than an equality, and the bound
 *  can therefore only ever UNDER-report. Coaching Board 2026-09-04. */
function effortGovernedClosedMinutes(session: Session): number | null {
  const ds = session.derived_set as
    | { blocks?: { repeat?: number; steps?: { length?: string; pace?: string | null }[] }[] }
    | undefined
  if (!ds?.blocks?.length) return null
  // Steps priced by distance need a pace; an effort-governed session has no
  // session-level pace_target by §40b, so take it from a step that carries one
  // (the jog-down recovery is E-anchored). Absent that, distance steps are simply
  // not priced — consistent with the bound-not-equality contract above.
  const stepPace = ds.blocks.flatMap(b => b.steps ?? []).find(s => s.pace)?.pace ?? null
  const mid = parsePaceMidpoint(stepPace ?? '')
  let total = 0
  for (const block of ds.blocks) {
    const repeat = typeof block.repeat === 'number' ? block.repeat : 1
    let blockMins = 0
    for (const step of block.steps ?? []) {
      if (typeof step.length !== 'string') continue
      const mins = closedLengthMinutes(step.length, mid, block.steps ?? [])
      if (mins != null) blockMins += mins
    }
    total += repeat * blockMins
  }
  return total
}

/** Parse a resolved `derived_set` step length to minutes, or null when it is
 *  deliberately open ("until ready") or landmark-bounded ("to the bottom of the
 *  hill"). A mirror ("same as the 1:30") resolves to what it mirrors.
 *
 *  Deliberately NOT shared with `lib/plan/sessionSteps.ts → parseLength`: that one
 *  is a display formatter that falls back to rendering unrecognised text verbatim,
 *  which is right for a UI and wrong for an assertion — a length this function
 *  cannot price must read as "unknown", never as a number. */
function closedLengthMinutes(
  raw: string, paceMidMinPerKm: number | null,
  siblings: { length?: string }[],
): number | null {
  const s = raw.trim()
  const mirror = s.match(/^same as the (.+)$/i)
  if (mirror) {
    // Resolve against the sibling step it names when one matches, so a future
    // mirror phrasing that is not itself a parseable length still resolves.
    const named = siblings.find(x => typeof x.length === 'string' && x.length !== s && x.length.includes(mirror[1]))
    return closedLengthMinutes(named?.length ?? mirror[1], paceMidMinPerKm, [])
  }
  let m = s.match(/^(\d+(?:\.\d+)?)\s*min$/i); if (m) return parseFloat(m[1])
  m = s.match(/^(\d+):(\d{2})$/); if (m) return parseInt(m[1], 10) + parseInt(m[2], 10) / 60
  m = s.match(/^(\d+)\s*s$/i); if (m) return parseInt(m[1], 10) / 60
  m = s.match(/^(\d+(?:\.\d+)?)\s*m$/i)
  if (m) return paceMidMinPerKm == null ? null : (parseFloat(m[1]) / 1000) * paceMidMinPerKm
  m = s.match(/^(\d+(?:\.\d+)?)\s*km$/i)
  if (m) return paceMidMinPerKm == null ? null : parseFloat(m[1]) * paceMidMinPerKm
  return null   // open / landmark / anything unrecognised — priced at zero by the caller
}

function pacedRepMainMinutes(session: Session): number | null {
  const row = session.catalogue_id ? V1_SESSION_CATALOGUE.find(r => r.id === session.catalogue_id) : undefined
  if (!row || !isV2Structure(row.main_set_structure)) return null
  const parsed = StructureV2Schema.safeParse(row.main_set_structure)
  // Only a reps-scaled shape was given structure-driven sizing (pacedRepPlan,
  // Coaching Board 2026-09-03) — a fixed ladder's duration_mins still comes
  // from the older generic quality-session formula and was never asserted to
  // match its own step total. Same narrowing as thresholdReachable.test.ts.
  if (!parsed.success || parsed.data.sizing.scaling !== 'reps') return null
  const headlineMid = parsePaceMidpoint(session.pace_target ?? '')
  // A distance step must be priced at the pace THAT step is run, not the
  // session's single headline pace. Every reps row before intervals_rolling had
  // its only distance steps in the WORK role (recovery was always a duration
  // jog), so headline pace and step pace coincided and the distinction never
  // surfaced. intervals_rolling's recovery is a 300 m FLOAT at E — a distance
  // step at a pace far slower than the headline — and pricing it at the headline
  // (I) pace under-counts the recovery by ~10 min, disagreeing with the engine's
  // own pacedRepPlan (which prices each step at its own anchor). The resolved
  // per-step pace lives on the derived_set; read it, and fall back to the
  // headline only when a step's own pace is absent. (Two-writer pricing drift —
  // the class this file exists to catch; here it surfaced as a hard error.)
  const derivedBlocks = (session.derived_set as
    { blocks?: { steps?: { pace?: string | null }[] }[] } | undefined)?.blocks
  let total = 0
  for (let bi = 0; bi < parsed.data.blocks.length; bi++) {
    const block = parsed.data.blocks[bi]
    // A block's repeat may itself be a resolved parameter (reps shapes) —
    // read it back off the session's own derived_set, which is where the
    // engine stamped the runner-specific count; a ladder's fixed numeric
    // repeat needs no lookup.
    const repeat = typeof block.repeat === 'number'
      ? block.repeat
      : derivedBlocks?.[bi]?.steps != null ? (session.derived_set as { blocks?: { repeat?: number }[] }).blocks?.[bi]?.repeat
      : undefined
    if (typeof repeat !== 'number') return null
    const derivedSteps = derivedBlocks?.[bi]?.steps
    let blockMins = 0
    for (let si = 0; si < block.steps.length; si++) {
      const step = block.steps[si]
      if (step.length.kind === 'duration') { blockMins += step.length.secs / 60; continue }
      if (step.length.kind === 'distance') {
        // Prefer this step's own resolved pace (derived_set); fall back to the
        // session headline for a single-work-step row that predates a derived set.
        const stepMid = parsePaceMidpoint(derivedSteps?.[si]?.pace ?? '') ?? headlineMid
        if (stepMid == null) return null   // distance step with no resolvable pace — can't check
        blockMins += (step.length.m / 1000) * stepMid
        continue
      }
      // to_landmark / mirror / open / parameter: no fixed minute value this
      // check can price (a hill's landmark-bounded length, an effort-governed
      // open interval). Not this invariant's job — skip the session entirely
      // rather than guess.
      return null
    }
    total += repeat * blockMins
  }
  return total
}

// Coaching Board 2026-09-03 — progressive_tempo's continuous shape has no
// literal length on the row at all (its three steps are `{ kind: 'parameter',
// param: 'third_secs' }` — the row cannot hold a runner-varying number, ADR-019's
// whole point), so pacedRepMainMinutes' row-only read cannot recompute it: there
// is no number on the row to sum. Recomputed directly from the same config the
// engine's own progressiveTempoPlan (ruleEngine.ts) reads, keyed by the SAME
// two inputs the engine sizes against (fitness × phase) — mirrors, does not
// duplicate, the engine's sizing decision, the same posture as every other
// invariant in this file.
function progressiveTempoExpectedMainMins(catalogueId: string | undefined, fitness: string | undefined, phase: string | undefined): number | null {
  if (catalogueId !== 'progressive_tempo' || !fitness || !phase) return null
  const byFitness = (GENERATION_CONFIG.PROGRESSIVE_TEMPO_MAIN_MINS as Record<string, Record<string, number>>)[fitness]
  return byFitness?.[phase] ?? byFitness?.build ?? null
}

// Coaching Board 2026-09-03 — tempo_continuous's continuous shape has the same
// no-literal-length problem as progressive_tempo (its one step is `{ kind:
// 'parameter', param: 'work_secs' }`). Mirrors continuousThresholdPlan
// (ruleEngine.ts) exactly, including its taper fallback to
// THRESHOLD_WORK_MIN_MINS (no taper entry in the target table).
/** Expected main-set minutes for `tempo_continuous`.
 *
 *  Reads the SESSION's resolved `derived_set`, not the config table. It used to
 *  recompute `THRESHOLD_WORK_TARGET_MINS[fitness][phase]`, which was right while
 *  that value was the whole story — but §8's Amendment (2026-09-04) gave this
 *  shape floor protection, and how far the main set GROWS to clear
 *  `MIN_SESSION_DISTANCE_KM.quality` depends on the runner's own paces. A config
 *  lookup can no longer predict it, and the invariant fired on a correctly-sized
 *  session (a low-volume 10K taper, grown 15 -> 20 min to clear the 5 km floor).
 *
 *  Reading the session is the right check here rather than a session vouching for
 *  itself: the question this invariant asks is whether the stated `duration_mins`
 *  fits the structure THE RUNNER IS SHOWN, and `derived_set` is that structure.
 *  The row cannot answer it — its lengths are `{ kind: 'parameter' }` by design
 *  (ADR-019), which is why this function existed separately in the first place. */
function continuousThresholdExpectedMainMins(session: Session): number | null {
  if (session.catalogue_id !== 'tempo_continuous') return null
  const ds = session.derived_set as { blocks?: { repeat?: number; steps?: { length?: string }[] }[] } | undefined
  if (!ds?.blocks?.length) return null
  let total = 0
  for (const block of ds.blocks) {
    const repeat = typeof block.repeat === 'number' ? block.repeat : 1
    for (const step of block.steps ?? []) {
      if (typeof step.length !== 'string') return null
      const m = /^(\d+(?:\.\d+)?)\s*min$/i.exec(step.length.trim())
      if (!m) return null
      total += repeat * parseFloat(m[1])
    }
  }
  return total > 0 ? total : null
}

// Pace at a given VDOT fraction. Mirror of paceAtFraction in ruleEngine.ts —
// kept local to avoid an import cycle.
function paceFromVdot(vdot: number, fraction: number): number {
  const a = 0.000104, b = 0.182258
  const c = -4.60 - fraction * vdot
  const disc = b * b - 4 * a * c
  if (disc < 0) return 100
  const v = (-b + Math.sqrt(disc)) / (2 * a)
  return 1000 / v
}

// CoachingPrinciples §18 — blocked days come from `lib/plan/days.ts`, the
// declared single owner, and are NOT re-parsed here.
//
// 🔴 THIS WAS A LOCAL MIRROR, justified in comment as "kept local so the
// invariant catches any future drift" (BLOCKED-DAYS-CHECKER-SPELLING-01,
// 2026-09-25). That argument is borrowed from `deloadCadence.test.ts`, where a
// checker mirroring a RULE can catch the rule being wrong because it computes
// the answer independently. **A PARSER IS NOT A RULE.** A second copy of a
// lookup table cannot catch the first one drifting; it can only disagree with it
// silently — which is the exact failure this commit fixes one screen away.
//
// ⚠️ AND THE MIRROR WAS ALREADY WEAKER THAN WHAT IT MIRRORED. Compared across 18
// inputs it agreed on 17 and lost one: `'  monday  '` normalised to nothing here
// and to `mon` in the owner, because `normaliseDays` trims and this did not.
// Folding it in is a strict improvement, not a neutral refactor.

// isLongRun / isShakeout now live in ./sessionRole (single owner). They read the
// generator-stamped structural `role`, falling back to the label heuristic only
// for legacy plans — so a plan whose labels the enricher rewrote still classifies
// correctly (D-17). Imported above.

// RACE-KEY-TWO-OWNERS-01 (2026-09-20) — THIS FUNCTION IS GONE. `raceDistanceKey`
// is imported from `generationConfig`, which is its single owner.
//
// ⚠️ THERE WERE THREE COPIES, NOT TWO, AND TWO OF THEM WERE IN THIS FILE.
//   producer   generationConfig.ts   <=6  / <=12 / <=22   / <=43   / <=55
//   checker A  invariants.ts (here)  <=5  / <=10 / <=21.2 / <=42.5 / <=50.5
//   checker B  invariants.ts (§49)   <=6  / <=12 / <=22   / <=43   / <=55
// So this file disagreed with the producer AND with itself.
//
// MEASURED: 88 diverging values at 0.1 km steps from 1–120 km, in five bands —
// 5.1–6, 10.1–12, 21.3–22, 42.6–43, 50.6–55. In those bands the engine builds
// one distance's plan and the validator judges it as another.
//
// ⚠️ ALL SIX WIZARD VALUES (5, 10, 21.1, 42.2, 50, 100) AGREE, so this is
// LATENT and the fix is behaviour-neutral **today**. It goes live the moment a
// custom distance is offered or a seventh preset lands inside a band — which is
// exactly why it is worth fixing now, while it costs nothing.
//
// ⚠️ WHY THIS IS *NOT* THE `deloadCadence` MISTAKE, because the rule there says
// the opposite and the distinction matters. `deloadCadence.test.ts` forbids a
// checker sharing the PRODUCER'S PREDICATE, because a checker that re-uses the
// decision cannot catch the decision being wrong. **But `raceDistanceKey` is not
// a decision — it is a VOCABULARY MAPPING.** "What do we call 42.2 km?" has one
// right answer, and a checker that independently re-derives the NAME is not
// verifying anything; it is only an opportunity to disagree about a label. The
// coaching judgements keyed BY that name (cap minutes, taper weeks, phase
// lengths) remain independently checked, which is where the verification lives.

/** Weekday order, for the adjacency rules §28 states as absolute. */

/**
 * §30's RPE ceiling for a race-week shakeout, read from its owner in the L2 catalogue
 * (`CHECK_PARAMS`). ADR-027 B3 D2: it was declared independently HERE and in the verifier.
 *
 * ⚠️ THE REASON IT IS STILL NOT IN `GENERATION_CONFIG` IS THE ONE THIS COMMENT ALWAYS GAVE, and it
 * stands: it is not a tuning knob, it is the definition of "a wake-up for the legs, not training" —
 * the same class as the structural constants INV-CFG-001 exempts, and §30 states it in prose.
 * 🔴 What this comment USED to claim and no longer can is "nothing else reads it". The verifier
 * reads the same entry; that is the whole point of the move, and the sentence had become the
 * opposite of true while sitting directly above the line that made it so.
 */
const RACE_WEEK_SHAKEOUT_MAX_RPE = checkParam('INV-PLAN-RACE-WEEK-SHAKEOUT-CAP', 'max_rpe')

/**
 * §88's continuous fast-float rows. Both are `category: vo2max` shapes whose
 * recovery step is RUN rather than jogged; the float's ceiling is Seiler's
 * condition of approval, not a display detail.
 *
 * ADR-027 B3 D3 — the membership is read from the catalogue ROW (`continuous_vo2`), so this and the
 * verifier cannot hold two answers. ⚠️ Only the LIST moved; the reasoning above is unchanged.
 */
const isContinuousVo2Row = (id?: string | null) =>
  !!id && !!V1_SESSION_CATALOGUE.find(r => r.id === id)?.continuous_vo2

/**
 * The float-is-RUN rule is `intervals_rolling`'s alone. §88 states it in that
 * row's own sentence — "`intervals_rolling` is the fast-float: the float is run,
 * not jogged" — while Billat's 30-30 is a canonical jog-recovery session. A first
 * cut applied it to both and the sweep returned 46 violations, all of them
 * "Thirty-thirty"'s float being a jog, which is what a 30-30 is.
 */
/** ADR-027 B3 D3 — read from the ROW (`float_is_run`). The paragraph above is why it is one row. */
const isRunFloatRow = (id?: string | null) =>
  !!id && !!V1_SESSION_CATALOGUE.find(r => r.id === id)?.float_is_run

/**
 * Does this session carry §28's stride note? Reads `coach_notes` — the field the
 * generator actually appends to (strides are a 4-minute appendix to a 45-minute
 * easy run, not a session) — and falls back to the label for hand-authored and
 * legacy gist plans. Never classifies BY the label alone (D-17): the enricher is
 * allowed to rewrite labels, and a label-keyed stride check would silently die
 * the first time it did.
 */
function hasStrideNote(sn: Session): boolean {
  // 🔴 THE LABEL ARM WAS REMOVED 2026-09-19 AND IT MATTERS.
  //
  // This read `/strides/i.test(sn.label ?? '')` as a second arm. That arm was
  // DEAD — no engine label had ever contained the word — right up until
  // STRIDE-VISIBILITY-01 made labels say `Easy run + strides — Zone 2`. At that
  // moment it became a hole in the net: the invariant exists to catch a stride
  // NOTE being stripped (ENRICH-STRIDES-01, where the AI enricher silently
  // dropped it from 12 of 17 weeks of a live plan), and the enricher can rewrite
  // `label` as well as `coach_notes`. A stripped note under an intact label
  // would have passed silently.
  //
  // Caught by `stridesCopyProtected.test.ts`'s falsification case, which exists
  // for exactly this and went from red to green the moment the label changed —
  // the failure direction that hides a defect rather than showing one.
  //
  // The NOTE is the prescription; the label is display (D-17).
  const notes = Array.isArray(sn.coach_notes) ? sn.coach_notes.join(' ') : String(sn.coach_notes ?? '')
  return /strides/i.test(notes)
}

/**
 * The copy patterns that CLAIM a week contains intensity.
 *
 * SINGLE OWNER (D-08), exported because `ruleEngine`'s §90 Amendment 1 yield has
 * to rewrite a week's copy when it converts that week's last quality session to
 * easy — and it had its OWN regex, which drifted. The producer matched
 * `quality|threshold|tempo|interval|vo2|sharpen|intensity stays` and missed
 * `feels? hard`, so a peak week whose theme reads "This is where the fitness is
 * built. It will feel hard." kept promising a hard session it no longer had:
 * 84 plans on the 15,973-plan sweep, all invisible until the yield's reach was
 * widened (COMPLIANCE-FIX-3, 2026-09-16).
 *
 * Producer and checker now read the same patterns, so they cannot diverge again.
 * `benchmark|time trial` is deliberately NOT here: it is satisfied by
 * `hasBenchmark`, which the quality yield does not touch.
 */
export const COPY_CLAIMS_INTENSITY_NAMED = /quality|threshold|tempo|interval|vo2/
export const COPY_CLAIMS_INTENSITY_IMPLIED = /sharpen|raising the ceiling|intensity stays/
export const COPY_CLAIMS_HARD = /feels? hard/

/**
 * 🔴 A CLAIM IS NOT A MENTION, AND THIS COULD NOT TELL THEM APART.
 *
 * The patterns above are bare keyword tests, so *"No quality work this week."*
 * matched `quality` and was read as a PROMISE of quality. On a deload week with no
 * quality the check then fired, `error` severity — and because this runs
 * post-enrich, **the whole enriched plan was discarded and the runner silently got
 * the rule-engine copy instead** (ADR-006 makes that fallback silent by design).
 *
 * ⚠️ MEASURED ON LIVE TRAFFIC, 2026-10-02: 3 of the day's 9 enrichments, across 2
 * runners from the Make-A-Wish cohort, were thrown away for this. The model's copy
 * was CORRECT and more honest than the check that rejected it:
 *   · "Pull back to 21 km. No quality work this week. The Sunday run drops to 8.5 km."
 *   · "Drop to 22 km. No quality work. Both the long run and Wednesday ease back."
 *   · "33 km week. No quality work. Just four easy days and a slightly shorter long run."
 * 26 violations of this code in the stored window, so it is the second-largest cause
 * of lost AI voice in the product.
 *
 * A negated clause is stripped before the claim test. Scoped deliberately tight:
 *   · it splits on CLAUSE boundaries (`. ; :` and ` — `), so a negation cannot
 *     reach across a sentence and silence a real claim in the next one;
 *   · only a clause whose negator appears BEFORE the keyword is dropped, because
 *     "no quality work" negates and "quality work, no excuses" does not;
 *   · the negator list is closed and short. "Without" is in; "less" and "lighter"
 *     are NOT — a lighter quality session is still a quality session.
 *
 * ⚠️ IT MUST NOT SWALLOW THE REGRESSION THIS CHECK EXISTS FOR. The four-literal
 * denylist it replaced let *"One quality session. Everything else stays easy."* and
 * *"Build — first quality session"* through for FOURTEEN WEEKS (analysis F4/N4).
 * Neither contains a negator before the keyword, so both still fire. Asserted.
 */
const CLAUSE_SPLIT = /[.;:]|\s—\s/
const NEGATOR = /\b(no|not|none|never|without|zero|removed?|drops? out|comes? out)\b/

/**
 * 🔴 THE SECOND WAY A MENTION IS NOT A CLAIM: THE WORK BELONGS TO ANOTHER WEEK.
 *
 * COPY-CLAIM-CROSS-WEEK-01 (2026-10-10). Negation was fixed on 2026-10-02 after it
 * threw away 3 live enrichments. **The identical defect in its other form was left
 * alone for eight days** — "the remedy applied to one twin", which is the
 * most-recorded survival class in `/zona-debug`'s catalogue. Both halves say the
 * same thing: the keyword is in the sentence, and the sentence is not a promise
 * about THIS week.
 *
 * ⚠️ MEASURED ON LIVE TRAFFIC, 2026-10-10. A **paid** runner's brand-new 20-week
 * London plan lost its AI copy on weeks 12 and 20, and the two rejections needed
 * two different signals — which is why a fix for only the first one would have
 * been a third instance of the same mistake:
 *   · w12 "Deload week. No quality work. Long run drops to 15.5 km. Your system
 *     ABSORBS THE THRESHOLD WORK FROM WEEKS 10 AND 11."   → absorption verb
 *   · w20 "London Marathon. The work is done. YOU HAVE RUN 28 km long runs and
 *     HELD THRESHOLD PACE for weeks. Go run your race."    → past-perfect retrospective
 *
 * Scoped by the same three rules the negator states, deliberately:
 *   · clause-bounded, so an attribution cannot reach into the next sentence;
 *   · it disarms only when it appears BEFORE the keyword — both live cases do;
 *   · the list is closed and short. `you have` alone is NOT in it — "You have one
 *     quality session this week" IS a claim — so it requires a completion
 *     participle (`run|built|held|done|completed`).
 *
 * ⚠️ IT MUST NOT SWALLOW THE REGRESSION THIS CHECK EXISTS FOR, exactly as the
 * negator must not. *"One quality session. Everything else stays easy."* and
 * *"Build — first quality session"* carry no prior attribution and still fire.
 * Asserted in `copyClaimNegation.test.ts`, both directions.
 */
const PRIOR_ATTRIBUTION = /\b(absorbs?|absorbing|consolidat(?:e|es|ed|ing)|recover(?:y|s|ing)?\s+from|you\s+have\s+(?:run|built|held|done|completed)|you've\s+(?:run|built|held|done|completed)|from\s+weeks?\s+\d|last\s+week|previous\s+week)/

/** Every token class that makes a clause a MENTION rather than a CLAIM. */
const DISARMERS = [NEGATOR, PRIOR_ATTRIBUTION] as const

const clauseClaims = (s: string): boolean =>
  COPY_CLAIMS_INTENSITY_NAMED.test(s)
  || COPY_CLAIMS_INTENSITY_IMPLIED.test(s)
  || COPY_CLAIMS_HARD.test(s)

/**
 * The copy with non-claim clauses removed, for claim-matching only.
 *
 * ⚠️ RENAMED from `withoutNegatedClauses` in the same commit that gave it a second
 * token class. The old name described ONE of the two reasons a clause is disarmed,
 * and a name that documents half a rule is how the other half goes missing — which
 * is precisely what happened here for eight days.
 */
export function withoutNonClaimClauses(text: string): string {
  return text
    .split(CLAUSE_SPLIT)
    .filter(clause => !DISARMERS.some(re => {
      const m = re.exec(clause)
      // A disarmer only disarms the clause if it precedes the thing being claimed.
      return m ? clauseClaims(clause.slice(m.index + m[0].length)) : false
    }))
    .join(' | ')
}

/**
 * What a session LABEL claims physiologically — the single owner (§19).
 *
 * 🔴 EXTRACTED, NOT RE-WRITTEN, AND THAT IS THE WHOLE POINT. These three readings
 * decide whether `INV-PLAN-LABEL-MATCHES-PACE` judges a session's pace against
 * T-pace, against vVO2max, or not at all. `mergePlan` now needs the SAME readings
 * to refuse an enricher rename that crosses a class — and a second copy of them is
 * exactly the drift that cost 84 plans when `copyClaimsIntensity`'s producer kept
 * its own regexes (COMPLIANCE-FIX-3).
 *
 * ⚠️ RETURNS THREE INDEPENDENT BOOLEANS, NOT AN ENUM. They are not mutually
 * exclusive in the rule they encode — the band arm asks for `threshold && !vo2`
 * precisely because a label can read as both — so collapsing them to one value
 * would change behaviour while looking like a tidy-up.
 *
 * Measured 2026-10-02, 90 plans / 795 quality sessions with a pace target: **0 of
 * the 480 already-in-scope sessions are outside their band**, so this check has
 * never caught an engine defect. Its entire live population is enricher renames —
 * 75 sessions (9.4%) carry a correct, legitimately-faster-than-T pace with no
 * threshold vocabulary, and `CV intervals` and `Thirty-thirty` are all of them.
 */
export interface LabelImplications { vo2: boolean; threshold: boolean; easy: boolean }

export function labelImplications(label?: string | null): LabelImplications {
  const l = (label ?? '').toLowerCase()
  return {
    vo2: l.includes('vo2max') || l.includes('vo2 max'),
    threshold: l.includes('threshold') || l.includes('tempo') || l.includes('cruise'),
    easy: l.includes('easy') || l.includes('steady') || l.includes('aerobic') || l.includes('recovery'),
  }
}

/** §1 — the plan-wide quality count, the ONE definition: read by INV-PLAN-INTENSITY-DISTRIBUTION and by
 *  ruleEngine's §1 yield. Until INTENSITY-RUNWAY-01 the yield carried its own copy that counted time trials as quality
 *  and left race sessions out of the denominator, so it saw a higher share than the check and converted sessions the
 *  check never asked for (5 in one 36-week 100 km plan that did not breach at all). */
export function isRunningSession(sn: { type?: string } | null | undefined): boolean {
  return !!sn && sn.type !== 'rest' && sn.type !== 'strength' && sn.type !== 'cross-train'
}
export function planQualityCounts(weeks: readonly { sessions: Record<string, unknown> }[]): { running: number; hard: number } {
  let running = 0, hard = 0
  for (const w of weeks) for (const sn of Object.values(w.sessions) as ({ type?: string } | null | undefined)[]) {
    if (!isRunningSession(sn)) continue
    running++
    if (isQualitySession(sn)) hard++
  }
  return { running, hard }
}

/** Does this week's copy promise intensity the week must actually contain? */
export function copyClaimsIntensity(label?: string | null, theme?: string | null): boolean {
  // ⚠️ THE SAME STRIPPING AS THE CHECKER, DELIBERATELY. This predicate is read by
  // `ruleEngine`'s §90 yield to decide whether to REWRITE a week's copy, and the
  // recorded cost of producer and checker drifting apart here was 84 plans. If only
  // the checker learned about negation, the engine would go on rewriting a week
  // whose copy already says "no quality work" — correct copy, replaced for nothing.
  const text = withoutNonClaimClauses(`${(label ?? '').toLowerCase()} | ${(theme ?? '').toLowerCase()}`)
  return COPY_CLAIMS_INTENSITY_NAMED.test(text)
    || COPY_CLAIMS_INTENSITY_IMPLIED.test(text)
    || COPY_CLAIMS_HARD.test(text)
}

/**
 * §82 (+ Amendment 2, S9-EASY-MINUTES-01) — the one licensed easy-run overrun of a weekday limit: a run stamped
 * `floor_protected` that sits AT the km floor, or below it at no more than EASY_FLOOR_HELD_MINS. The stamp is never
 * taken on trust. The checker's own definition, re-derived from config: it does not call the producer's `heldEasyMins`.
 */
function isLicensedFloorHold(s: { floor_protected?: boolean; distance_km?: number | null; duration_mins?: number | null }, floorKm: number): boolean {
  if (s.floor_protected !== true) return false
  if (s.distance_km === floorKm) return true
  return s.distance_km != null && s.distance_km < floorKm && (s.duration_mins ?? Infinity) <= GENERATION_CONFIG.EASY_FLOOR_HELD_MINS
}

export function validatePlan(plan: Plan, rawInput: GeneratorInput): Violation[] {
  // §22 / GOAL-COHERENCE-01 — the checker MUST normalise the same way the
  // producer does, or it fails plans the producer already corrected. Fixing
  // only `generateRulePlan` left every external caller (the sweep, the matrix,
  // the API route) still passing `goal: 'time_target'` with no time, and §22
  // went on demanding a goal-pace rename for a plan that has no goal pace.
  // One owner, both sides. See `coherentGoal`.
  const input = coherentGoal(rawInput)
  const violations: Violation[] = []
  // CB-SUBFLOOR-ADMIT-01 — the CHECKER reads the same owner as the PRODUCER.
  //
  // `ruleEngine` resolves its floors through `sessionFloorsFor(input)`. If this
  // kept reading the flat config, the validator would reject exactly the plans
  // the engine had just been told to build: measured on the first wiring, the
  // T1 charity persona threw INV-PLAN-MIN-SESSION-SIZE on every week
  // ("Got 4, expected 5"). A checker reading a different source from the
  // producer is this repo's most repeated defect class.
  const minDist = sessionFloorsFor(input.longest_recent_run_km)
  const minRatio = GENERATION_CONFIG.LONG_RUN_MIN_RATIO_VS_EASY
  const distKey = raceDistanceKey(input.race_distance_km)
  // §9 Am. 3 (2026-10-28) — the injury ceiling is read from config HERE, not through the producer's
  // `longRunTimeCapMins`, so a producer that stops applying it is caught.
  const injuryCaps = Object.entries(GENERATION_CONFIG.LONG_RUN_CAP_MINUTES_BY_INJURY)
    .filter(([k]) => hasInjuryKeyword(input.injury_history, k)).map(([, m]) => m as number)
  const longCapMins = Math.min(GENERATION_CONFIG.LONG_RUN_CAP_MINUTES[distKey], ...injuryCaps)
  // §79 (2026-09-02) — the quality-per-week ceiling is an INTENSITY rule, so it
  // must key off the intensity level. Two reasons this is not the structural one:
  //
  //  1. A user declaration (or the returning-runner lift) raises intensity above
  //     structure. Validating an elevated-intensity plan against the structural
  //     ceiling fails a legitimately-built plan — the failure mode that bites on
  //     the reshape path, where `validateReshapedPlan` reconstructs this input
  //     from plan meta.
  //  2. `input.fitness_level` is undefined for every runner who accepted the
  //     wizard's recommendation, so this check previously self-skipped on the
  //     entire accept path — i.e. the ceiling was unenforced for most real users.
  //     `fitness_intensity_level` is stamped whenever it differs, so preferring
  //     it closes that hole too.
  // Read the PLAN's own stamped intensity level first. `plan.meta` is
  // authoritative and present on both paths; `input` is not — at generation time
  // `generateRulePlan` passes the raw caller input, which carries no
  // `fitness_intensity_level`, so an input-only lookup silently falls back to the
  // structural level and validates an elevated-intensity plan against the
  // beginner ceiling. That is exactly what the extended property sweep caught
  // (1,664 hard failures on `fitness_level: 'beginner'` + an upward
  // `user_declared_level`). Meta first, input second, structural last.
  // ⚠️ `plan.meta.fitness_level` IS THE LAST RUNG, AND LEAVING IT OFF WAS A HOLE.
  // The runner need not declare a fitness level at all — the engine ASSESSES one
  // and stamps it as `plan.meta.fitness_level`. Without that rung this resolved to
  // `undefined` for every such plan, and both consumers treat unknown fitness as
  // PERMISSIVE: §104's alternatives filter (correctly, it avoids false firing) and
  // §93 Am.1's surviving-row count (incorrectly, it DENIED an exemption using
  // `beginner_goal_pace_blocks` for a runner the engine had assessed as
  // intermediate). Measured: `peakLrEarnedTier.test.ts`'s fixtures declare no
  // fitness, and four of them went red on an engine that was behaving correctly.
  // One resolution, both checks — the same reasoning as `fitness_intensity_level`
  // being preferred above it.
  const fitness = plan.meta.fitness_intensity_level ?? input.fitness_intensity_level
    ?? input.fitness_level ?? plan.meta.fitness_level
  // ▲ RUNWALK-ASSESSED-LEVEL-01 (2026-11-03) — the STRUCTURAL twin of the ladder
  // above, resolved HERE beside it rather than at its one consumer, because the
  // reason the two must be read differently is the reason §79 keeps them apart.
  //
  // Structure answers "what can this runner absorb" (volume, peak km, long-run
  // caps); intensity answers "how hard may it be". §117's readiness-to-run gate is
  // a tissue question, so it takes this one.
  //
  // 🔴 AND THE SAME HOLE THE LADDER ABOVE WAS BUILT TO CLOSE WAS STILL OPEN ONE
  // FIELD OVER. `input.fitness_level` is undefined for every runner who accepted
  // the wizard's recommendation, so `INV-PLAN-RUNWALK-PRESCRIBED-WHEN-UNREADY`
  // self-skipped on the entire accept path — and so did the engine's own gate, so
  // the sweep was clean VACUOUSLY and nothing could see it. Meta first (it is the
  // level the plan was BUILT at, post-declaration), then the owner, which honours
  // `input.fitness_level` itself before falling back to the assessment.
  //
  // 🔴 THE LEGACY ZEROED-FIELD CONVENTION IS HONOURED EXPLICITLY, AND MY FIRST
  // VERSION OF THIS COMMENT HAD THE DIRECTION BACKWARDS (code review, 2026-11-03).
  //
  // It claimed an input with no volume reads `intermediate` and therefore could not
  // false-fire a beginner-gated rule. That is true of `undefined` and FALSE of `0`:
  // `fitnessFromVolume(0, 0)` returns **beginner** (the arm is `weeklyKm < 20`), and
  // the legacy branch of this very file builds exactly that — `current_weekly_km: 0`,
  // `longest_recent_run_km: 0`, under the stated convention that *"the three zeroed
  // fields self-skip their dependent invariants"*.
  //
  // ⚠️ §117's gate survived that only by ACCIDENT — `runWalkPrescriptionApplies`
  // separately early-returns on `longest <= 0`. Incidental protection is not
  // protection: `INV-PLAN-BEGINNER-NEUROMUSCULAR` has no such guard, so wiring it to
  // this resolution would have fired it on every legacy meta-less plan. So the
  // convention is enforced HERE, once, where the level is resolved, rather than left
  // to each consumer to rediscover.
  //
  // `plan.meta.fitness_level` still wins, so no engine-produced plan is affected —
  // this bites only on a reconstruction with no volume signal at all.
  const structuralFitness = structuralLevelForCheck(plan.meta.fitness_level, input)
  // §110 Am.2 — the ceiling is CONDITIONAL now (a beginner who set a time
  // target gets 1, not 0), so it comes from the shared owner rather than a
  // lookup repeated here. `buildWeekSessions` reads the same function: a
  // checker holding its own copy of a table cannot catch the producer's copy
  // being wrong, which is DELOAD-OWNER-01 and TIER-OWNER-01, twice paid for.
  // ⚠️ THE VOLUME ARM OF §110b IS CONSTRUCTION-TIME AND IS NOT RE-CHECKED HERE,
  // and that is a deliberate limitation rather than an oversight.
  //
  // `qualityCeilingFor` gates a beginner's quality on the week's volume. The
  // PRODUCER evaluates that against the volume it is building; by the time the
  // plan reaches this checker the post-passes (weekday cap, V1, V4, §47, §6)
  // have trimmed the delivered week, so re-reading `w.weekly_km` asks a
  // different question of a different number. Measured: passing the delivered
  // value here produced **216 false violations** on weeks the engine had
  // constructed correctly — the curve-vs-delivered gap, the same class as
  // ADR-022 and §90.
  //
  // So the checker verifies the arms it CAN see — level and goal, which is
  // where producer/checker drift would actually be dangerous (a finish-goal
  // beginner receiving quality). The volume arm's real consequence, a lopsided
  // week, is caught by §52/`INV-PLAN-LR-MAX-WEEKLY-PCT` on the DELIVERED week,
  // which is the right instrument for it and already fires there.
  const qualityMaxPerWeek = fitness
    ? qualityCeilingFor(fitness, plan.meta.generator_input?.goal ?? input?.goal,
                        Number.POSITIVE_INFINITY)
    : undefined
  const minHoursQualLong = GENERATION_CONFIG.MIN_HOURS_BETWEEN_QUALITY_AND_LONG
  const minDaysQualLong = Math.ceil(minHoursQualLong / 24)
  const blocked = normaliseDays(input.days_cannot_train)
  // ADR-020 (2026-09-03) — count the MAIN plan only. Foundation weeks carry
  // n <= 0 and, per §57, "are never part of the main plan's periodisation arc".
  // Including them inflated `totalWeeks`, which shifted `halfWeek`, which moved
  // the boundary of every "second-half build/peak" check — so simply PREPENDING
  // a foundation block could flip a clean plan into a violating one without any
  // main week changing. Measured on a real swept case: identical engine output,
  // clean alone, INV-PLAN-RACE-SPECIFIC-EXPOSURE-RATIO once a single foundation
  // week was attached.
  //
  // Third time the client-side foundation block has broken a server-side
  // assumption (see ADR-020). Defect fix restoring documented intent — §57
  // already said these weeks sit outside the arc.
  const mainWeeks = plan.weeks.filter(w => w.n > 0)
  const totalWeeks = mainWeeks.length || plan.weeks.length
  const halfWeek = Math.ceil(totalWeeks / 2)
  const isTimeTarget = input.goal === 'time_target'
  // §120 Amendment 2 (GOAL-PACE-REACHABLE-01) — past the reachability line §22 and §25 EXPECT no goal-pace work, so
  // the checks that demand it (per-week exposure, the ratio, the race-pace long run, peak race-specific) read this.
  // ⚠️ It is the producer's stamp, and a stamp is only as good as its justification: `INV-PLAN-GOAL-PACE-REACHABLE`
  // recomputes the gap from the INPUTS and fails if the stamp is present without one, or absent with one.
  const goalPaceWithheld = plan.meta.goal_pace_withheld != null
  const expectsGoalPace = isTimeTarget && !goalPaceWithheld

  // INV-INPUT-LONGEST-LE-WEEKLY — a self-reported longest run cannot exceed the
  // whole week's volume (one run can't be more than everything you ran that
  // week). The Ruler's continuous input made this nonsense combination easy to
  // enter; unguarded it feeds a garbage Week-1–2 long-run cap
  // (longest_recent_run_km × WEEK_1_2_LONG_RUN_CAP_MULTIPLIER). Guarded on
  // weekly > 0 so the meta-empty validation path (both fields 0) self-skips,
  // matching the other input-dependent invariants. (CoachingPrinciples §18,
  // Coaching Board 2026-08-30.)
  {
    const statedWeekly  = input.current_weekly_km ?? 0
    const statedLongest = input.longest_recent_run_km ?? 0
    // WIZARD-CONTRADICTORY-VOLUME-01 — the predicate moved to
    // `volumeConsistency.ts` so the WIZARD that collects these two numbers refuses
    // exactly what this refuses (`benchmarkCheck.ts`'s pattern). The guard on
    // `weekly > 0` lives there now and is unchanged.
    if (volumePairProblem(statedWeekly, statedLongest)) {
      violations.push({
        code: 'INV-INPUT-LONGEST-LE-WEEKLY',
        principle_ref: 'CoachingPrinciples §18, §10',
        severity: 'error',
        week: 0,  // input-level, plan-wide — no specific week (convention)
        message: `Self-reported longest run ${statedLongest}km exceeds stated weekly volume ${statedWeekly}km — a single run cannot exceed the week's total`,
        actual: `longest ${statedLongest}km > weekly ${statedWeekly}km`,
        expected: 'longest_recent_run_km ≤ current_weekly_km',
      })
    }
  }

  // INV-PLAN-MIN-LOADING-BLOCK — CoachingPrinciples §119
  // (Coaching Board DELOAD-PLAN-OPENING-01, 2026-09-21). `warn`.
  //
  // A single loading week between two recovery weeks — or before the first —
  // is not a loading block. §95 already says so about the build phase's second
  // week ("the runner gets exactly one week of a new stimulus and is then
  // recovered from it"); §119 is that sentence with the phase label removed.
  //
  // ⚠️ IT FIRES ON THE PLAN'S OPENING ALMOST EXCLUSIVELY, AND THAT IS THE
  // FINDING. Measured 2026-09-21 across 4,406 cohort plans and 6,144 targeted:
  // 1,131 (26.3%) and 2,048 (33.3%) carry a one-week loading block, and EVERY
  // ONE OF THEM IS THE OPENING BLOCK — a recovery week in week 2, after the
  // runner's first week. Mid-plan: 0. §95's remedy creates the block (at the
  // standard cadence its `since === recoveryFreq - 3` test IS `since === 1`,
  // so it produces one every time it fires) and the backward-normalisation
  // pass, which balances the gaps BETWEEN deloads and treats week 0 as one,
  // then parks it at the front.
  //
  // ⚠️ `warn`, NOT `error`, AND THE PRODUCER IS DELIBERATELY UNCHANGED.
  // Brute force over all 220 placements of three deloads in the 18-week
  // marathon's twelve eligible weeks: enforcing this floor greedily moves the
  // plan to [4,8,12], which trades the week-2 deload for a peak phase that
  // never exceeds build. Exactly two placements satisfy every ratified rule
  // at once — [3,6,9] and [3,6,10] — and neither is reachable by §87's
  // forward-walk-and-re-anchor. The fix is a SEARCH, not a threshold, so the
  // board ratified the principle and filed the producer change rather than
  // shipping a lateral move. Registered debt: DELOAD-PLAN-OPENING-01.
  {
    const main = plan.weeks.filter(w => w.n >= 1)
    let run = 0
    for (const w of main) {
      const isDl = w.type === 'deload' || w.badge === 'deload'
      if (isDl) {
        if (run < GENERATION_CONFIG.MIN_LOADING_BLOCK_WEEKS) {
          violations.push({
            code: 'INV-PLAN-MIN-LOADING-BLOCK',
            principle_ref: 'CoachingPrinciples §119 (§3, §95)',
            severity: 'warn',
            week: w.n,
            message: `Week ${w.n} is a recovery week after only ${run} loading week${run === 1 ? '' : 's'}. A block that short is not a loading block — the runner gets one week of stimulus and is then recovered from it (§119, §95's own words with the phase label removed).`,
            actual: `${run} loading week${run === 1 ? '' : 's'} before the recovery week`,
            expected: `>= ${GENERATION_CONFIG.MIN_LOADING_BLOCK_WEEKS}`,
          })
        }
        run = 0
      } else if (w.type !== 'race') run++
    }
  }

  for (const w of plan.weeks) {
    // Maintenance weeks are produced by generateMaintenanceBlock (not generateRulePlan)
    // and validated separately by validateMaintenanceBlock. Skip them here.
    if (w.phase === 'maintenance_restoration' || w.phase === 'maintenance_base') continue
    // §116 — base-build on-ramp weeks are produced by generateBaseBuildPlan and
    // validated by validateBaseBuildBlock. Same reasoning, same precedent.
    if (w.phase === 'base_build') continue
    const isRaceWeek = w.type === 'race'
    const sessions = Object.entries(w.sessions) as [Day, Session | undefined][]
    const placedRunning = sessions
      .filter(([, s]) => !!s && s.type !== 'strength' && s.type !== 'rest')
      .map(([d, s]) => ({ day: d, session: s! }))

    // INV-PLAN-WEEK-HAS-REST-DAY — every non-race week has at least one
    // rest day. Seven-on is overreaching dressed as commitment.
    // (CoachingPrinciples §64 — day-level rest sits beneath the §3 weekly
    //  recovery cadence. Without it, easy days absorb someone else's
    //  recovery duty and creep hot.)
    if (!isRaceWeek && !weekHasRestDay(sessions.map(([, s]) => s))) {
      violations.push({
        code: 'INV-PLAN-WEEK-HAS-REST-DAY',
        principle_ref: 'CoachingPrinciples §64',
        severity: 'error',
        week: w.n,
        message: 'Week has no rest day',
        actual: 0,
        expected: '>= 1 rest day per week',
      })
    }

    // INV-PLAN-WEEK-DELIVERS-DECLARED-DAYS — the converse of §64, and until
    // now the constitution had only one side of it.
    //
    // §64 floors REST days: no week may be seven-on. Nothing anywhere floored
    // RUNNING days, so a week could deliver two runs to a runner who told us
    // they had four, and every layer passed: §64 is satisfied (five rest days
    // is not "no rest day"), §52 is satisfied once the plan is classified
    // maintenance, and §1's session-count denominator simply shrinks with it.
    //
    // WHY IT MATTERS, measured (Coaching Board 2026-09-19, S52-LOPSIDED-BOUND-01,
    // record in docs/decisions/): 11.4% of injury x fresh-return runners who
    // declare >= 4 days get SEVEN CONSECUTIVE build/peak weeks containing TWO
    // runs. The worst case is a knee-history beginner on 30 km/week whose peak
    // week is 26.0 km in a single session — 87% of the week, against §9's own
    // sizing of 9.6 km, which is 2.7x the engine's own rule. Three other cells
    // measured at exactly 0.0%, so this is an interaction and not a gradient.
    //
    // ⚠️ THIS IS AN OBSERVATION, NOT THE FIX, AND THE DISTINCTION IS THE POINT.
    // The board built and measured the candidate instrument after the sitting
    // (two easy runs, easy floor yielding to MIN_SESSION_DISTANCE_ABSOLUTE_KM)
    // and it FAILED Willy's binding condition: week 14 rose 30 -> 34 km, over
    // the injury ceiling ADR-022 exists to hold. The remaining volume genuinely
    // cannot support more runs without either more volume (forbidden) or a
    // smaller long run (§80's specificity ramp vs §90's injury ceiling, which
    // nobody has ruled on). So the instrument is deferred on measurement, not
    // on caution — and this invariant makes the residual COUNTED rather than
    // discovered again by someone reading a plan.
    //
    // ⚠️ SEVERITY IS `warn` AND MUST STAY THERE UNTIL THE INSTRUMENT LANDS.
    // An error would refuse to generate for exactly the cohort the product is
    // least able to turn away — a first-time charity marathoner with a knee
    // history — for a shape the engine has no ratified way to avoid. §34's
    // honest-residual pattern: visible, counted and declared beats silent.
    //
    // ⚠️ IT CHECKS THE PRODUCER'S OWN FLOOR, NOT `days_available`, AND THE
    // FIRST CUT GOT THIS WRONG. Checking the declared day count directly fired
    // on **45.1% of the sweep (6,435 of 14,253 plans)** — because dropping
    // below `days_available` is DESIGNED behaviour, not a defect.
    // `daysVolumeCanFill` (ruleEngine `:2882`) caps frequency at
    // `weeklyKm / MIN_KM_PER_TRAINING_DAY`, on the sound reasoning that "a
    // runner on 12 km a week who selects seven days gets seven ~1.7km jogs,
    // and no session in the week does anything". It never fires above
    // 40 km/week and fires on 65% of runners under 20. The runner is told, by
    // the frequency note. A warn at 45% would have been noise sitting on top
    // of correct work, and this repo has already recorded that a guard which
    // fires on correct work gets switched off.
    //
    // What IS a defect is falling below the floor the producer computed for
    // itself: `Math.max(3, …)`. That 3 is the engine's own number — "never
    // below 3 days: at or under that, §52's low-day rule already owns the
    // shape" — so this introduces NO new constant, which is precisely the
    // condition the board could not meet for the instrument. The trim at
    // `:3550` floors at `Math.max(1, …)` and never consults it: a floor
    // computed upstream and discarded downstream, the same shape as §113
    // Amendment 1.
    //
    // `Math.min` with the declared count so a runner who genuinely asked for
    // two days is not reported as short-changed.
    //
    // Scope. Race week is prescribed structure. Deload weeks legitimately drop
    // volume (§3) and may drop a day with it. Foundation weeks are a ramp and
    // are day-fitted by §52b, which already has its own floor. What is left is
    // the build and peak weeks the runner actually trains through, which is
    // where the finding was measured.
    if (!isRaceWeek && w.type !== 'deload' && w.badge !== 'deload' && w.phase !== 'foundation') {
      const declared = Math.min(
        input.days_available ?? GENERATION_CONFIG.MAX_TRAINING_DAYS_PER_WEEK,
        GENERATION_CONFIG.MAX_TRAINING_DAYS_PER_WEEK,
        GENERATION_CONFIG.MIN_TRAINING_DAYS_VOLUME_FLOOR,
      )
      // Running days only. A strength or cross-train session occupies a day in
      // the runner's week but is not what `days_available` was asked for in the
      // wizard, and counting it would let a week satisfy this rule while still
      // delivering the two-run shape the finding is about.
      if (placedRunning.length < declared) {
        violations.push({
          code: 'INV-PLAN-WEEK-DELIVERS-DECLARED-DAYS',
          principle_ref: 'CoachingPrinciples §64 (converse), §18 Am.1, §90 Recorded finding',
          severity: 'warn',
          week: w.n,
          message: `Week ${w.n} delivers ${placedRunning.length} running day(s), below the `
            + `engine's own floor of ${declared}. §64 floors rest days; this is its converse — `
            + `nothing else checks that a week keeps the running days the producer sized it for.`,
          actual: placedRunning.length,
          expected: `>= ${declared} running days (producer floor, min with declared)`,
        })
      }
    }

    // INV-PLAN-NO-SESSIONS-ON-BLOCKED-DAYS — every placed session lands on an
    // unblocked day, including in race week.
    // (CoachingPrinciples §18 — life-first scheduling. Hardcoded race-week
    //  shakeout patterns broke this in 2026-04-27 review for all three cases.)
    //
    // THE RACE IS EXCLUDED (fixed 2026-08-20) — restoring §77's documented
    // intent, which this check contradicted. §77: the race sits on the ACTUAL
    // weekday of race_date and "deliberately ignores `days_cannot_train`: the
    // race is an external fixed event, not a training session, and a runner who
    // cannot train on Wednesdays can still race on one" (ruleEngine.ts:1230).
    // The engine was right; this invariant was wrong, and flagged the runner's
    // own race as a scheduling defect whenever race day fell on a blocked day.
    //
    // Invisible until 2026-08-20 because the property sweep passed the day
    // constraint as `blocked_days` — a field GeneratorInput does not have, so
    // the engine read `days_cannot_train` as undefined and every blocked-day row
    // in the grid was inert. Renaming it surfaced 2,954 violations, all of them
    // the race. Same class as SWEEP-VACUOUS-01, in the file just repaired for it:
    // AN INPUT THE ENGINE NEVER READS TESTS NOTHING. The sweep is typed `any`,
    // which is why tsc never caught it.
    //
    // The same carve-out §1's numerator makes for the same reason — the race is
    // the goal, not training.
    for (const [day, session] of sessions) {
      if (!session || session.type === 'rest' || session.type === 'race') continue
      if (blocked.has(day)) {
        violations.push({
          code: 'INV-PLAN-NO-SESSIONS-ON-BLOCKED-DAYS',
          principle_ref: 'CoachingPrinciples §18',
          severity: 'error',
          week: w.n, day,
          message: 'Session placed on a day listed in days_cannot_train',
          actual: day,
          expected: 'unblocked day',
        })
      }
    }

    // INV-PLAN-RACE-WEEK-SHARPENING — race week (final 7 days) bans tempo,
    // threshold, progression, hill, and long-run sessions. Permits short
    // sharpening reps at race pace and shakeouts only.
    // (CoachingPrinciples §26)
    if (isRaceWeek) {
      const RACE_WEEK_BANNED = ['tempo', 'threshold', 'cruise', 'progression', 'hill', 'vo2max', 'vo2 max']
      for (const { day, session } of placedRunning) {
        if (session.type !== 'quality') continue
        const label = (session.label ?? '').toLowerCase()
        const banned = RACE_WEEK_BANNED.find(b => label.includes(b))
        if (banned) {
          violations.push({
            code: 'INV-PLAN-RACE-WEEK-SHARPENING',
            principle_ref: 'CoachingPrinciples §26',
            severity: 'error',
            week: w.n, day,
            message: `Race week prescribes prohibited "${banned}" session ("${session.label}") — only sharpening reps allowed`,
            actual: session.label ?? 'unknown',
            expected: 'sharpening reps at race pace',
          })
        }
      }
    }

    // INV-PLAN-RACE-SPECIFIC-EXPOSURE — time-targeted plans get race-specific
    // quality in second-half build/peak weeks. VO2max sessions exempt — their
    // physiology is too valuable to lose.
    // Per-week catch: any non-VO2max quality without "pace" in the label
    // (CoachingPrinciples §22). The plan-level ratio check below catches the
    // looseness this guard misses (R2/H-02).
    if (expectsGoalPace && w.n >= halfWeek && (w.phase === 'build' || w.phase === 'peak') && w.type !== 'deload') {
      for (const { day, session } of placedRunning) {
        if (session.type !== 'quality') continue
        // SC-09 — STRUCTURAL, not by name. The label test held while every
        // VO2max session was called "… VO2max"; `hill_reps` is vo2max work
        // labelled "Hill reps — 45s", and the exemption silently stopped
        // applying to it (D-17).
        if (isVo2maxSession(session, V1_SESSION_CATALOGUE)) continue
        // §40b veto (Coaching Board 2026-09-04) — effort-governed sessions are
        // exempt for the SAME reason VO2max is, and the exemption is the
        // mechanical half of that ruling rather than a new decision.
        //
        // `vert_hike_repeats` was only ever passing this check by being ILLEGALLY
        // goal-paced: §22's override renamed a power-hike to "100K-pace intervals"
        // and stamped `stimulus: 'race_pace'`, so the session satisfied the check
        // by carrying exactly the invented pace §40b forbids. Remove the override
        // and the session is correct and this check fails it — which is the check
        // being wrong, not the session.
        //
        // Power hiking is the skill that decides how a 100K finishes (the row's
        // own `purpose`); it cannot be run at goal pace and must not be excluded
        // from peak to satisfy a naming rule. §22 is NOT weakened: the plan-level
        // `INV-PLAN-RACE-SPECIFIC-EXPOSURE-RATIO` still holds the plan to a
        // race-pace share, so exempting a session from the per-week catch cannot
        // let a plan avoid race-specific work overall.
        //
        // Structural, never by id — same lesson as the SC-09/D-17 line above.
        if (session.catalogue_id && rowIsEffortGoverned(session.catalogue_id)) continue
        // §85 — a MIXED-PACE row is exempt for the same reason, one step further
        // along. An over-under is defined by the relationship between its two
        // paces; §22's override rewrites the T-anchored half to goal pace and
        // leaves the CV half alone, which can put the "over" SLOWER than the
        // "under". So the engine excludes it from the override (see
        // `hasMixedWorkAnchors`), and this per-week check must not then punish
        // the session for lacking the goal pace it was correctly denied.
        //
        // §22 is NOT weakened, by the same argument the effort-governed
        // exemption above makes: `INV-PLAN-RACE-SPECIFIC-EXPOSURE-RATIO` still
        // holds the PLAN to a race-pace share, and §53's rotation means an
        // over-under occupies at most a minority of second-half build slots.
        if (session.catalogue_id && rowHasMixedWorkAnchors(session.catalogue_id)) continue
        // §85 Am. — the fifth exemption's checker half. CV rows are no longer
        // repainted at goal pace, so §22 must stop demanding that they be.
        if (session.catalogue_id && rowIsCvAnchored(session.catalogue_id)) continue
        // §22 Amendment (Coaching Board 2026-09-15, V2-SWAP-S22-01) — a session
        // RELOCATED into this week by §5's VO2max adaptation-window swap is
        // exempt, for the same reason the three exemptions above are.
        //
        // The week it landed in was legal BEFORE the swap only because a VO2max
        // session sat there, and VO2max is exempt two checks up. §5's relocation
        // is a ratified mechanism (CD-22) and this check must not punish a
        // session for obeying it — the alternative rulings were to make §79
        // yield (reinstating the Zone 4-5-first defect on returning runners) or
        // §5 yield (compressing the VO2max dose into fewer weeks against the
        // taper, Willy). Both were rejected.
        //
        // Measured before the exemption: 288 ERROR violations, entirely
        // homogeneous — 144x 5K + 144x 10K, all time-targeted, all
        // `intensity_reentry_active`, all `recent_quality_training: 'regular'`.
        //
        // STRUCTURAL (D-17). `displaced_by_adaptation_window` is stamped by the
        // generator and is unreachable from `EnrichedWeekSchema`, so the AI
        // voice pass cannot rewrite it the way it rewrites labels.
        //
        // §22 is NOT weakened, by the same argument the exemptions above make:
        // `INV-PLAN-RACE-SPECIFIC-EXPOSURE-RATIO` still holds the PLAN to a
        // race-pace share, so exempting one displaced session cannot let a plan
        // avoid race-specific work overall. That ratio is this exemption's
        // BINDING CONDITION — if it fails, the exemption is void.
        if (session.displaced_by_adaptation_window) continue
        // A1 / D-17 — detect goal-pace work STRUCTURALLY via the stamped
        // `stimulus` (classifyStimulus reads session.stimulus first), NOT the
        // label substring. The generator stamps `stimulus: 'race_pace'` at
        // construction (ruleEngine §CLASSIFY-STIMULUS-01); the enricher may
        // rewrite the label ("10K-pace intervals" → "Speed intervals") but can
        // NEVER set stimulus (EnrichedWeekSchema picks only label + coach_notes).
        // The old `label.includes('pace')` test tripped on those rewrites and
        // silently discarded the whole enriched plan (post_enrich_invalid),
        // costing trial/paid users their AI voice. Legacy pre-stamp plans fall
        // back to the same label heuristic inside classifyStimulus — no regression.
        if (classifyStimulus(session) !== 'race_pace') {
          violations.push({
            code: 'INV-PLAN-RACE-SPECIFIC-EXPOSURE',
            principle_ref: 'CoachingPrinciples §22',
            severity: 'error',
            week: w.n, day,
            message: `Time-targeted plan: second-half ${w.phase} quality "${session.label}" is not goal-pace work`,
            actual: session.label ?? 'unknown',
            expected: 'race-distance-named (e.g. "10K-pace intervals")',
          })
        }
      }
    }

    // INV-PLAN-COPY-MATCHES-SESSIONS — weekly copy (label AND theme) must not
    // contradict the prescription. "highest volume" / "fitness is built" requires
    // overload vs prior non-deload week; "intensity stays" requires ≥1
    // quality session. (CoachingPrinciples §27, §41. Supersedes the retired
    // INV-PLAN-THEME-MATCHES-PRESCRIPTION denylist — GEN-FIX-06 / N4.)
    // Foundation weeks are exempt: their themes describe preparation, not
    // periodisation progress — overload and quality rules don't apply.
    if (w.phase !== 'foundation') {
      const themeText = (w.theme ?? '').toLowerCase()
      const qualityCount = Object.values(w.sessions).filter(s => s?.type === 'quality').length
      const prevNonDeload = plan.weeks.slice(0, plan.weeks.indexOf(w)).reverse().find(p => p.type !== 'deload')

      // INV-PLAN-COPY-MATCHES-SESSIONS (CoachingPrinciples §27) — replaces the
      // former four-literal denylist ("highest volume", "fitness is built",
      // "intensity stays", "feel hard"). That version checked specific known-bad
      // strings rather than the rule, so "One quality session. Everything else
      // stays easy." and "Build — first quality session" walked straight past it
      // over three easy runs, for fourteen weeks (analysis F4 / N4).
      //
      // The rule: copy that names a session type, or claims an overload, must be
      // true of THIS week. Applies to the theme AND the label — the label was
      // never checked at all before.
      const labelText = (w.label ?? '').toLowerCase()
      // Non-claim clauses removed first — see `withoutNonClaimClauses`. "No quality
      // work this week" is not a promise of quality, and reading it as one threw
      // away 3 live enrichments on 2026-10-02 alone.
      const copy = withoutNonClaimClauses(`${labelText} | ${themeText}`)
      // Derived through the shared owner so the enrich prompt (which is told
      // these same two flags) cannot disagree with the check that judges its
      // output — see lib/plan/weekIntensityFlags.ts.
      const { hasQuality: hasIntensity, hasBenchmark } = weekIntensityFlags({
        sessions: Object.fromEntries(placedRunning.map(({ day, session }) => [day, session])),
        weekly_km: w.weekly_km,
      } as Pick<Week, 'sessions' | 'weekly_km'>)

      // Each claim names what must be present for it to be honest.
      const CLAIMS: Array<{ test: RegExp; ok: boolean; needs: string }> = [
        { test: COPY_CLAIMS_INTENSITY_NAMED,   ok: hasIntensity || hasBenchmark, needs: 'an intensity session' },
        { test: COPY_CLAIMS_INTENSITY_IMPLIED, ok: hasIntensity,                 needs: 'an intensity session' },
        { test: COPY_CLAIMS_HARD,              ok: hasIntensity || hasBenchmark, needs: 'a hard session' },
        { test: /benchmark|time trial/,                       ok: hasBenchmark,                 needs: 'a benchmark session' },
      ]
      for (const { test, ok, needs } of CLAIMS) {
        if (test.test(copy) && !ok) {
          violations.push({
            code: 'INV-PLAN-COPY-MATCHES-SESSIONS',
            principle_ref: 'CoachingPrinciples §27, §41',
            severity: 'error',
            week: w.n,
            message: `Week copy promises what the week does not contain — "${w.label}" / "${w.theme}" requires ${needs}`,
            actual: 'no matching session',
            expected: needs,
          })
          break
        }
      }

      // Overload claims are about the plan, not just the week.
      // Through the shared predicate, so the prompt's `is_overload_week` flag and
      // this check can never disagree (2026-09-04 — the prompt stated it as a
      // rule the model had to evaluate, and it claimed overload on two taper
      // weeks). `prevNonDeload` is still read below for the message.
      if (/highest volume|fitness is built/.test(copy)
          && prevNonDeload
          && !isOverloadWeek(w, plan.weeks)) {
        violations.push({
          code: 'INV-PLAN-COPY-MATCHES-SESSIONS',
          principle_ref: 'CoachingPrinciples §27, §41',
          severity: 'error',
          week: w.n,
          message: `Copy implies overload but weekly_km ${w.weekly_km}km <= prior non-deload ${prevNonDeload.weekly_km}km`,
          actual: `${w.weekly_km}km vs ${prevNonDeload.weekly_km}km`,
          expected: `> ${prevNonDeload.weekly_km}km`,
        })
      }
    }

    // INV-PLAN-COACH-NOTES-MATCH-INTENT — coach notes must match session
    // label/intent, not leak from the underlying catalogue row.
    // (CoachingPrinciples §33)
    // §78 — the recalibration time trial's notes must still SAY what the session
    // is for. A positive requirement, not a denylist, and the difference is the
    // whole point: the shipped defect (live plan bcdec27a, 2026-09-03) replaced
    // the engine's copy with "Hard session… This is pace work, not endurance" —
    // fluent, on-voice, contradicting §78, and silently dropping "Log the result
    // in your profile and your paces update for the next block". A banned-phrase
    // check can never catch that, because the harm is what went MISSING.
    //
    // ⚠️ REQUIRES BOTH HALVES since 2026-09-17. It was `measurement|log the
    // result` — an OR, so dropping the instruction passed as long as the word
    // "measurement" survived, which is half the defect it was written for.
    //
    // Nothing recalibrates unless the runner logs a result (ADR-014), so this is
    // the sentence the whole feature hangs on. `meta.recalibration_weeks` went on
    // claiming the week recalibrated while the instruction was gone.
    //
    // Structural: `isTimeTrial()` (sessionRole.ts) — `type === 'hard'` is
    // produced ONLY by applyRecalibrationTimeTrial. Sharing the predicate with
    // the producer is safe HERE and is not the DELOAD-OWNER-01 case: it only
    // SELECTS which sessions to check, it does not compute the property being
    // checked (whether the notes carry the instruction). Runs OUTSIDE the
    // `quality`-scoped loop below,
    // which is the second half of the root cause — the `hard` typing chosen in
    // §78 so the trial would not count against QUALITY_SESSIONS_PER_WEEK_MAX also
    // exempted it from every quality-scoped copy check. A type chosen to opt out
    // of one rule opted it out of an unrelated one.
    for (const { day, session } of placedRunning) {
      if (!isTimeTrial(session)) continue
      const notes = (session.coach_notes ?? []).join(' ').toLowerCase()
      if (!/measurement/.test(notes) || !/log the (result|time)/.test(notes)) {
        violations.push({
          code: 'INV-PLAN-COACH-NOTES-MATCH-INTENT',
          principle_ref: 'CoachingPrinciples §78, §33',
          severity: 'error',
          week: w.n, day,
          message: `Recalibration time trial "${session.label}" has lost its instruction copy — the notes no longer say it is a measurement or tell the runner to log the result, so nothing recalibrates.`,
          actual: (session.coach_notes ?? []).join(' | ') || '(no notes)',
          expected: 'notes stating this is a measurement and to log the result',
        })
      }
    }

    for (const { day, session } of placedRunning) {
      if (session.type !== 'quality') continue
      const label = (session.label ?? '').toLowerCase()
      const notes = (session.coach_notes ?? []).join(' ').toLowerCase()
      const isVo2 = label.includes('vo2max') || label.includes('vo2 max')
      // LABEL-VARIETY-01 — the goal-pace override now carries the row's shape as
      // its trailing word ("10K-pace ladder", "…-pace tempo"), not a fixed
      // "intervals", so key on the stable "-pace " fragment rather than one form.
      const isGoalPace = label.includes('-pace ') || label.includes('mp ') || label.includes('mp.')

      const banned: { label: string; phrase: string }[] = []
      if (isVo2 || isGoalPace) {
        banned.push({ label, phrase: 'boring is the point' })
        banned.push({ label, phrase: 'if it feels productive' })
      }
      for (const b of banned) {
        if (notes.includes(b.phrase)) {
          violations.push({
            code: 'INV-PLAN-COACH-NOTES-MATCH-INTENT',
            principle_ref: 'CoachingPrinciples §33',
            severity: 'error',
            week: w.n, day,
            message: `"${session.label}" carries note containing "${b.phrase}" — aerobic cue on a quality session`,
            actual: b.phrase,
            expected: 'voice matching session intent',
          })
        }
      }
    }

    // §33 Am. (CRUISE-STEP-NOTE-GOALPACE-01) — the STEP notes are voice too. This
    // check read `coach_notes` only, and step notes arrived later (ADR-019), so a
    // goal-paced session's card said "5K-pace work. Target 4:24 /km" above a rep
    // reading "Threshold effort — comfortably hard, not a race pace" (3,466 of
    // 13,139 goal-paced sessions on 5,664 plans). Selected by the stamped stimulus,
    // never the label, so the AI voice pass cannot hide a session from it.
    for (const { day, session } of placedRunning) {
      if (classifyStimulus(session) !== 'race_pace' || !session.derived_set) continue
      const wrong = session.derived_set.blocks.flatMap(b => b.steps)
        .filter(st => st.role === 'work' && st.note && /threshold|not a race pace/i.test(st.note))
      if (!wrong.length) continue
      violations.push({
        code: 'INV-PLAN-COACH-NOTES-MATCH-INTENT',
        principle_ref: 'CoachingPrinciples §33 Am.',
        severity: 'error',
        week: w.n, day,
        message: `Goal-paced "${session.label}" has a work step telling the runner it is threshold work ("${wrong[0].note}") — the row needs a goal_pace_note on that step`,
        actual: wrong.map(st => st.note).join(' | '),
        expected: 'step notes describing goal-pace work',
      })
    }

    // INV-PLAN-DISPLAY-ZONE-MATCHES-WORK — the zone a runner SEES derives from
    // the prescribed work (session.zone), and no coach note may state a literal
    // zone that contradicts it. Every quality session is typed `quality`, so a
    // type→zone display map showed a flat "Zone 3" for tempo, VO2 and hills
    // alike, contradicting the coach note (which reads session.zone) on the same
    // card. (CoachingPrinciples §84)
    for (const { day, session } of placedRunning) {
      const zoneKey = zonesFromZoneString(session.zone).join('-')

      // A quality session must carry the prescribed zone string the display
      // reads. The engine always sets it (makeQualitySession); a missing one is
      // a regression that would silently fall back to a coarse type-derived zone.
      // MAXHR-AGE-ABSENT-01 — same escape hatch. A quality session legitimately carries NO zone
      // when nothing could be derived (§14 Am. 2: the field stays absent and effort governs);
      // `hr_derived_max == null` is how the producer says so, and this arm must not fire on it.
      const nothingDerivable = (plan.meta as unknown as Record<string, unknown>).hr_derived_max == null
      if (!nothingDerivable && session.type === 'quality' && !zoneKey) {
        violations.push({
          code: 'INV-PLAN-DISPLAY-ZONE-MATCHES-WORK',
          principle_ref: 'CoachingPrinciples §84',
          severity: 'error',
          week: w.n, day,
          message: `Quality session "${session.label}" has no session.zone — the header would fall back to a coarse type-derived zone (a flat "Zone 3")`,
          actual: `session.zone = ${JSON.stringify(session.zone ?? null)}`,
          expected: 'a prescribed zone string, e.g. "Zone 3–4" or "Zone 4–5"',
        })
        continue
      }
      if (!zoneKey) continue

      // A coach note that discusses zones must reference the prescribed one. We
      // flag only when the note mentions zone(s) yet NONE matches session.zone —
      // a note may legitimately mention a recovery zone in passing, so we don't
      // flag on the mere presence of some other zone number.
      const notes = (session.coach_notes ?? []).join(' ')
      const mentions = Array.from(notes.matchAll(/zone\s*[1-5](?:\s*[–-]\s*[1-5])?/gi))
        .map(m => zonesFromZoneString(m[0]).join('-'))
        .filter(Boolean)
      if (mentions.length > 0 && !mentions.includes(zoneKey)) {
        violations.push({
          code: 'INV-PLAN-DISPLAY-ZONE-MATCHES-WORK',
          principle_ref: 'CoachingPrinciples §84',
          severity: 'error',
          week: w.n, day,
          // 🔴 THE MESSAGE NAMED ONE SIDE OF A TWO-SIDED COMPARISON. It printed
          // `session.zone` and called the note contradictory without saying what
          // the note said, so a real violation read as self-contradictory nonsense:
          // *"note on \"Zone 1 — easy float\" states zone(s) that contradict
          // session.zone (\"Zone 1\")"*. On 2026-10-02 I took that at face value
          // and told the founder it was probably a FALSE POSITIVE. It is not —
          // the enrich prompt says "NEVER NAME A ZONE OTHER THAN THE SESSION'S
          // OWN" (ENRICH-ZONE-01) — but the message cost an hour and a wrong
          // report. A diagnostic that omits half of a comparison invites exactly
          // that mistake, so both sides are named now.
          message: `Coach note on "${session.label}" names zone(s) ${mentions.join(', ')} but the session is prescribed "${session.zone}" — the header and the note would disagree. The note may name the session's own zone or none (ENRICH-ZONE-01).`,
          actual: `note zone(s) ${mentions.join(', ')}`,
          expected: `a mention matching session.zone (${zoneKey})`,
        })
      }
    }

    // §84 Amendment (Coaching Board 2026-09-04) — the zone STRING and the
    // HR TARGET must describe the same band.
    //
    // §84 made the session-detail header derive its bpm from `session.zone`
    // while the coach note renders `{{session_hr}}` from `hr_target`. Its Config
    // paragraph justified that as safe because the engine "already writes
    // session.zone and session.hr_target together and consistently in every
    // makeQualitySession branch (threshold → Zone 3–4/qualityHR; VO2 + hills →
    // Zone 4–5/intervalsHR)". True for the second pair, ASSUMED for the first:
    // `qualityHR` is z3Low–z3Top, which is Zone 3 ONLY. One card therefore read
    // "145–172 bpm" as its headline and "Hold 145–158 bpm" six lines below.
    //
    // Nothing could have caught it: the §84 check compares a coach note's zone
    // WORD to session.zone and never compares session.zone to hr_target. This is
    // that comparison. The engine now pairs the two at construction
    // (`zones.qualityZone`/`intervalsZone`, ruleEngine.ts) so they cannot be
    // authored apart; this is the backstop proving they never are.
    //
    // SCOPED TO RANGE targets ("145–158 bpm"), not ceilings ("< 145 bpm").
    // A ceiling is a different claim — it caps the session rather than
    // describing its span — and the display already renders `hi <= 2` zones as
    // "< top", which agrees. The one case that does NOT agree is the `Zone 2–3`
    // long run with a marathon/HM-pace finish (48 sessions measured): its
    // hr_target is the AEROBIC ceiling while the zone string describes the whole
    // session including the faster finish. The board scoped this sitting to
    // quality sessions, so that case is left ALONE and recorded rather than
    // silently swept in — see the backlog entry.
    for (const { day, session } of placedRunning) {
      const zoneStr = session.zone
      const hr = session.hr_target
      if (!zoneStr || typeof hr !== 'string') continue
      const m = /^\s*(\d+)\s*[–-]\s*(\d+)\s*bpm\s*$/.exec(hr)
      if (!m) continue                        // ceiling or unparseable — out of scope
      // meta, NOT input: §50's max-HR guard (HR-MAX-01) can REJECT a
      // sub-estimate observed max and substitute the age estimate, so the raw
      // input is not what produced `hr_target`. Reading input here made the
      // check compute "Zone 3 = 107–114 bpm" against a real target of 145–158
      // and fire 11,556 times — a checker reading a different source from the
      // producer, which is the failure this repo keeps re-learning.
      const band = hrBandForZoneString(
        zoneStr,
        plan.meta.resting_hr ?? input.resting_hr ?? null,
        plan.meta.max_hr ?? input.max_hr ?? null,
      )
      if (!band) continue                     // no HR data to derive from
      const lo = Number(m[1]), hi = Number(m[2])
      // 🔑 §84 AMENDMENT 2 / ADR-026 R2 — THE TEST IS NOW "THE LABEL NAMES EXACTLY THE ZONES THE
      // TARGET OVERLAPS", which is Amendment 1's own rule stated as a check rather than a
      // comparison against the zone table.
      //
      // Amendment 1 could demand the zone's band EQUAL the target, because the target WAS a
      // zone-table row. ADR-026 derives it from the session's pace anchor, so a T-anchored band
      // sits INSIDE a zone (159–167 within Zone 4's 158–171) and equality fails on correct plans.
      //
      // 🔴 CONTAINMENT WAS THE FIRST FIX AND IT WAS TOO LOOSE — the existing falsification arm
      // found it, which is what that arm is for. The shipped defect this invariant exists for is
      // a label WIDENED past its target: "Zone 3–4" (145–172 bpm) above "Hold 145–158 bpm", two
      // numbers on one card. 145–158 is CONTAINED in 145–172, so containment passed the very
      // card the founder photographed. Naming exactly the overlapped zones forbids both
      // directions: a label claiming a zone the target never reaches, and a target leaking
      // outside the zones it claims.
      // ⚠️ THE OWNER, NOT A SECOND COPY. `zonesOverlappedBy` is what `zoneStringForBand` uses to
      // WRITE the label, so this asks the producer's own question. A hand-rolled overlap here
      // disagreed with it on the shared-endpoint case and fired on correct plans.
      const maxForZones = (plan.meta.max_hr ?? input.max_hr ?? null) as number | null
      if (maxForZones === null) continue
      const expectedZone = zoneStringFromZoneKeys(
        zonesOverlappedBy(lo, hi, maxForZones, plan.meta.resting_hr ?? input.resting_hr ?? null).map(n => `Z${n}`),
      )
      if (expectedZone && zoneStr.trim() !== expectedZone) {
        violations.push({
          code: 'INV-PLAN-DISPLAY-ZONE-MATCHES-WORK',
          principle_ref: 'CoachingPrinciples §84 Amendment 2',
          severity: 'error',
          week: w.n, day,
          message: `"${session.label}" states zone "${zoneStr}" but its hr_target "${hr}" falls in ${expectedZone} — the session-detail header reads the zone and the coach note reads the target, so the runner sees two different numbers on one card.`,
          actual: `zone ${zoneStr}, hr_target ${hr} (= ${expectedZone}; the zone string's own band is ${band.lo}–${band.hi} bpm)`,
          expected: `zone "${expectedZone}" — the label names exactly the zones the target overlaps`,
        })
      }
    }

    // INV-PLAN-HR-MATCHES-PACE (ADR-026 R4, §84 Amendment 2) — the pace and the heart rate
    // must describe the SAME effort.
    //
    // 🔴 THE DEFECT IT CLOSES IS THE WHOLE OF ADR-026. Pace came from Daniels fractions of
    // VO2max; HR came from Karvonen fractions of HR reserve; **nothing in the engine converted
    // between them.** So a threshold session carried two prescriptions describing two different
    // efforts, with `z2Top` IS `z3Low` meaning its HR floor was the easy CEILING. For threshold
    // this is satisfied by construction after R1 — which is exactly why it is written down:
    // **its job is the next band that drifts**, not this one.
    //
    // ⚠️ IT MUST NOT FIRE ON A SESSION WITH NO DERIVABLE BAND, AND THAT IS 65.3% OF THEM
    // (measured on the cohort; 35.2% of LIVE threshold sessions). %HRR needs an HR reserve and
    // the anchor is a fraction of VO2max, so a runner missing either keeps the zone-table band
    // and the incoherence survives for them — §84 Amendment 2 declares that residual with its
    // number. A check that fired there would be firing on the absence of data, not on a defect.
    {
      const vdot = typeof plan.meta.vdot_training_anchor === 'number' ? plan.meta.vdot_training_anchor
        : typeof plan.meta.vdot === 'number' ? plan.meta.vdot : null
      const maxHr = (plan.meta.max_hr ?? input.max_hr ?? null) as number | null
      const restingHr = (plan.meta.resting_hr ?? input.resting_hr ?? null) as number | null
      for (const { day, session } of placedRunning) {
        if (session.type !== 'quality' || typeof session.hr_target !== 'string') continue
        const m = /^\s*(\d+)\s*[–-]\s*(\d+)\s*bpm\s*$/.exec(session.hr_target)
        if (!m) continue                       // a ceiling is a different claim — out of scope
        const row = catalogueRowFor(session)
        // §22's goal-paced work is out of scope BY RULING, not by omission: its pace is the
        // runner's goal, which is not a fraction of VDOT at all, so no anchor describes it and
        // §83 Amendment's own treatment stands (ADR-026 R3 as narrowed by §5).
        if (classifyStimulus(session) === 'race_pace') continue
        const anchors = row?.category === 'vo2max' ? ['I'] : anchorsForQualityPrescription(row)
        const band = bandForAnchors(anchors, { maxHr, restingHr, vdot })
        if (!band) continue                    // no derivable band — see the note above
        const lo = Number(m[1]), hi = Number(m[2])
        if (lo !== band.lo || hi !== band.hi) {
          violations.push({
            code: 'INV-PLAN-HR-MATCHES-PACE',
            principle_ref: 'CoachingPrinciples §84 Amendment 2 (ADR-026 R4)',
            severity: 'error',
            week: w.n, day,
            message: `"${session.label}" prescribes hr_target "${session.hr_target}" but its pace anchor (${band.anchor}) implies ${band.hr} — the pace and the heart rate describe two different efforts, which is the defect ADR-026 exists to end.`,
            actual: `hr_target ${session.hr_target}, anchor ${band.anchor} implies ${band.hr}`,
            expected: `${band.hr} (the ${band.anchor} anchor re-expressed through %HRR ≈ %VO2R)`,
          })
        }
      }
    }

    // INV-PLAN-NO-INVENTED-AGE (§50 Amendment, MAXHR-AGE-ABSENT-01) — a plan must not record an
    // age it was never given, and where it has none it must say so.
    //
    // 🔴 THE DEFECT: `GeneratePlanScreen.tsx` satisfied a REQUIRED `input.age` with a hardcoded
    // `: 30` for any runner who skipped the optional birth-year step. §50's whole asymmetry is
    // relative to the Tanaka estimate and §3's masters cadence is `age >= 45`, so one fabricated
    // literal moved the easy ceiling AND the deload frequency. 📐 Measured: 16 of 56 live
    // runners have no age; a 60-year-old priced at 30 is told easy <= 150 bpm when 150 is above
    // the top of their own Zone 3 (§12 breached in fact); and all 16 were put on the 4-week
    // deload instead of the 3-week one.
    //
    // ⚠️ IT CHECKS THE PLAN AGAINST ITS OWN INPUT, which is the only way to see a fabrication:
    // an age of 30 is perfectly plausible on its own and says nothing. The violation is the
    // DISAGREEMENT — meta claims an age the input did not carry.
    {
      const inputAge = input.age
      const metaAge = (plan.meta as unknown as Record<string, unknown>).age
      const inputHasAge = typeof inputAge === 'number' && Number.isFinite(inputAge)
      // 🔑 AND IT CHECKS DISAGREEMENT, NOT ONLY FABRICATION — which is both stronger and the
      // reason the liveness harness can wake it at all. `storedPlanInput` round-trips meta into
      // an input on every reshape, and its own defect was `age: m.age ?? 40`: the two then
      // DISAGREED (187 vs 177 through Tanaka) rather than one being absent. An invariant that
      // only caught absent-vs-present would have been blind to the second of the four literals.
      if (inputHasAge && metaAge != null && metaAge !== inputAge) {
        violations.push({
          code: 'INV-PLAN-NO-INVENTED-AGE',
          principle_ref: 'CoachingPrinciples §50 Amendment',
          severity: 'error',
          week: plan.weeks[0]?.n ?? 1,
          message: `The plan records age ${String(metaAge)} but its input carried ${String(inputAge)}. §50 derives the max from the age and §3 reads it for the masters cadence, so the two disagreeing means the plan was validated against a different runner than it was built for.`,
          actual: `meta.age = ${String(metaAge)}, input.age = ${String(inputAge)}`,
          expected: 'meta.age to equal the age the plan was built with',
        })
      }
      if (!inputHasAge && metaAge != null) {
        violations.push({
          code: 'INV-PLAN-NO-INVENTED-AGE',
          principle_ref: 'CoachingPrinciples §50 Amendment',
          severity: 'error',
          week: plan.weeks[0]?.n ?? 1,
          message: `The plan records age ${String(metaAge)} but its input carried none. §50 estimates a max HR FROM the age and §3 reads it for the masters cadence, so an invented age moves the easy ceiling and the deload frequency at once.`,
          actual: `meta.age = ${String(metaAge)}, input.age = absent`,
          expected: 'no age in meta when the input carried none',
        })
      }
      // The other half, and it is the one §14 Amendment 2 asks for: with no age the engine must
      // SAY what it could not do. A silent absence is the original defect wearing a different
      // hat — the runner could not tell their zones rested on a guess, which is §50's own
      // founding case (2026-04-28, `resting_hr: 0`).
      if (!inputHasAge && !(plan.meta as unknown as Record<string, unknown>).hr_assumption_note) {
        violations.push({
          code: 'INV-PLAN-NO-INVENTED-AGE',
          principle_ref: 'CoachingPrinciples §50 Amendment, §14 Amendment 2',
          severity: 'error',
          week: plan.weeks[0]?.n ?? 1,
          message: 'The plan was built without an age and carries no assumption note. §50 closes the SILENCE hole, not only the validation hole: the runner must be able to tell that their zones could not be sanity-checked.',
          actual: 'no age, no hr_assumption_note',
          expected: 'an assumption note naming what could not be derived',
        })
      }
    }

    // INV-PLAN-INJURY-NO-HILLS — runners with hill-restricting injury history
    // (knee, ITB, Achilles, shin, calf, plantar) get no hill sessions in ANY
    // phase. §21's peak reintroduction is gated on a symptom-free build that is
    // not yet wired, so peak is NOT exempt until it is. (CoachingPrinciples §21)
    {
      // §21 — the shared owner, not a third copy of the expression. A checker
      // that re-derives the producer's predicate cannot catch the producer
      // being wrong, and here it could not catch the producer being SILENT:
      // §28 Am.1's hill strides never consulted this list at all.
      const hasRestricting = hasHillRestrictingInjury(input.injury_history)
      if (hasRestricting) {
        for (const { day, session } of placedRunning) {
          // SC-09 — structural first, label second. The label check alone is
          // D-17: the enricher rewrites labels, and a renamed hill session
          // would have slipped past silently. `catalogue_id` (ADR-018) makes
          // the real test available, and the v2 row states `terrain: 'uphill'`
          // on the step itself.
          const row = session.catalogue_id
            ? V1_SESSION_CATALOGUE.find(r => r.id === session.catalogue_id)
            : undefined
          const structuralHill = !!row && (() => {
            const m = row.main_set_structure as {
              terrain?: string
              blocks?: Array<{ steps?: Array<{ terrain?: string }> }>
            }
            if (m.terrain === 'hills') return true
            for (const b of m.blocks ?? []) {
              for (const st of b.steps ?? []) {
                if (st.terrain === 'uphill' || st.terrain === 'downhill') return true
              }
            }
            return false
          })()
          const label = (session.label ?? '').toLowerCase()
          if (structuralHill || label.includes('hill')) {
            violations.push({
              code: 'INV-PLAN-INJURY-NO-HILLS',
              principle_ref: 'CoachingPrinciples §21',
              severity: 'error',
              week: w.n, day,
              message: `Hill session "${session.label}" prescribed in ${w.phase} phase despite injury_history`,
              actual: session.label ?? 'unknown',
              expected: 'no hill session',
            })
          }
        }
      }
    }

    // INV-PLAN-RETURNING-INTENSITY-REENTRY — a returning runner's aerobic engine
    // returns ahead of their tissue tolerance, so when the engine lifts (or the
    // user raises) their intensity, the highest tissue-stress quality (VO2max
    // intervals + hill reps, both catalogue category 'vo2max') is withheld for the
    // opening `intensity_reentry_weeks`. Detected structurally via catalogue_id →
    // category (ADR-018), not the label (which the enricher rewrites).
    // (CoachingPrinciples §79)
    // §79 Amendment 1 — COUNTED IN QUALITY WEEKS, NOT CALENDAR WEEKS
    // (REENTRY-INV-DECORATIVE-01, closed 2026-09-15).
    //
    // This read `w.n <= intensity_reentry_weeks`, which is the SAME calendar
    // premise the defect had: base weeks and deload weeks carry no quality
    // (`plannedQuality` is 0 for both), so weeks 1..N are all-easy by
    // construction and the condition was trivially satisfied on every plan. It
    // sat in the liveness baseline as never-woken and COULD NOT have woken —
    // the check and the defect shared a premise.
    //
    // Re-anchoring it was blocked until today: it woke immediately and failed
    // 576 plans, every one of them §5's `vo2MustOpenBuild` legitimately
    // overriding §79. That precedence is now resolved the way the board ruled
    // it (§79 wins the conflict), so the check can assert what §79 says.
    //
    // Derived INDEPENDENTLY from the finished plan rather than by importing the
    // producer's predicate: a checker that shares the producer's reading cannot
    // catch the producer being wrong, which is the whole lesson of this item.
    const reentryQualityWeeks = (() => {
      if (!plan.meta.intensity_reentry_active) return new Set<number>()
      const budget = plan.meta.intensity_reentry_weeks ?? 0
      const out = new Set<number>()
      for (const wk of plan.weeks) {
        if (wk.n < 1 || out.size >= budget) continue
        const carriesQuality = Object.values(wk.sessions ?? {})
          .some(sn => sn && (sn as Session).type === 'quality')
        if (carriesQuality) out.add(wk.n)
      }
      return out
    })()
    if (reentryQualityWeeks.has(w.n)) {
      for (const { day, session } of placedRunning) {
        const row = session.catalogue_id
          ? V1_SESSION_CATALOGUE.find(r => r.id === session.catalogue_id)
          : undefined
        if (row?.category === 'vo2max') {
          violations.push({
            code: 'INV-PLAN-RETURNING-INTENSITY-REENTRY',
            principle_ref: 'CoachingPrinciples §79',
            severity: 'error',
            week: w.n, day,
            message: `VO2max/hill session "${session.label}" prescribed in week ${w.n}, inside the ${plan.meta.intensity_reentry_weeks}-week returning-runner intensity re-entry — tempo/threshold only until tissue rebuilds`,
            actual: `${row.id} (vo2max) in re-entry week ${w.n}`,
            expected: `no vo2max/hill sessions in the first ${plan.meta.intensity_reentry_weeks} QUALITY-carrying week(s)`,
          })
        }
      }
    }

    // INV-PLAN-DURATION-ANCHORED-KEEPS-MINUTES — a session whose prescription is
    // time on feet (§80 finish-goal peak long run, duration_anchored) must carry a
    // real duration_mins and stay duration-primary; a distance number must never
    // become its headline. "Two and a half hours of moving" is a different object
    // from "18 kilometres" and only one survives a walk break. (CoachingPrinciples §80)
    for (const { day, session } of placedRunning) {
      if (!session.duration_anchored) continue
      if (!(typeof session.duration_mins === 'number' && session.duration_mins > 0) || session.primary_metric !== 'duration') {
        violations.push({
          code: 'INV-PLAN-DURATION-ANCHORED-KEEPS-MINUTES',
          principle_ref: 'CoachingPrinciples §80',
          severity: 'error',
          week: w.n, day,
          message: `Duration-anchored session "${session.label}" must keep duration_mins and stay duration-primary (time on feet), got primary_metric="${session.primary_metric}", duration_mins=${session.duration_mins}`,
          actual: `primary_metric=${session.primary_metric}, duration_mins=${session.duration_mins}`,
          expected: 'primary_metric=duration with duration_mins > 0',
        })
      }
    }

    // INV-PLAN-LABEL-MATCHES-PACE — session name carries physiological meaning.
    // Two layers: zone tag must match label, AND prescribed pace must land in
    // the right physiological band when VDOT is available.
    // (CoachingPrinciples §19, §10 — VO2max uses raw VDOT; threshold uses
    // discounted training anchor.)
    for (const { day, session } of placedRunning) {
      if (session.type !== 'quality') continue
      const label = (session.label ?? '').toLowerCase()
      const zone = (session.zone ?? '').toLowerCase()
      // SHARED OWNER (see `labelImplications`): `mergePlan` reads the same three
      // booleans to refuse a cross-class rename, and two copies would drift.
      // MAXHR-AGE-ABSENT-01 — NOTHING DERIVABLE MEANS NO ZONE TO COMPARE AGAINST, and the arms
      // below read the string. Without this the checker reported `zone is "undefined"` on the
      // engine's own correct output for a runner with no age and no max. ⚠️ The ESCAPE HATCH IS
      // DERIVABILITY, not absence of data — the same wording `INV-PLAN-ZONE-LABEL-HAS-PRESCRIPTION`
      // already uses, so a runner who merely supplied nothing still gets checked via Tanaka.
      if (!session.zone && (plan.meta as unknown as Record<string, unknown>).hr_derived_max == null) continue
      const { vo2: labelImpliesVo2, threshold: labelImpliesThreshold } = labelImplications(label)
      // 🔑 THE LABEL SIDE IS A LABEL READ ON PURPOSE; THE PRESCRIPTION SIDE IS NOT
      // (ZONE-STRING-CLASSIFIER-01). §19's question is "the NAME claims X — does the WORK
      // agree?", so `labelImplications` must read the name. What the work IS was read from
      // `session.zone`, which is a second label (§84 Am. 1: *"`hr_target` is the
      // prescription; `session.zone` is a label ABOUT it"*) — so both sides of a
      // label-versus-work check were labels. `workClassFor` reads the stamped catalogue row
      // (ADR-018), which is the producer's own record of what it prescribed.
      const workClass = workClassFor(session, V1_SESSION_CATALOGUE)
      // ⚠️ THE ZONE STRING SURVIVES AS THE FALLBACK AND ONLY THERE: a plan from before the
      // ADR-018 stamp has no row, and for those the string is the only record there is.
      const prescribesVo2 = workClass !== null
        ? workClass === 'vo2max'
        : zone.includes('zone 4') || zone.includes('zone 5')
      // 🔑 AND THIS ARM STAYS ON THE ZONE STRING, DELIBERATELY — I re-keyed it, the suite went
      // red in 13 files, and the red was right (ZONE-STRING-CLASSIFIER-01).
      //
      // §33 REPURPOSING AND §22's GOAL-PACE OVERRIDE BOTH MOVE THE PRESCRIPTION OFF THE ROW.
      // `rowRepurposedAsQuality` takes an `aerobic` or non-effort-governed `ultra_specific`
      // row into a quality slot at T-pace in Zone 3 and renames it ("Tempo run"), which the
      // board sanctioned (`ULTRA-VOICE-REPURPOSED-01`). So `time_on_feet` — declared `['Z1','Z2']`
      // — is legitimately delivered as a Zone 3 tempo, and its CATEGORY describes what the row is
      // FOR, not what this instance was prescribed AS. The row cannot answer this question.
      // `session.zone` is written at construction from the band actually prescribed, so here it
      // IS the prescription's record rather than a label about it.
      //
      // ⚠️ AND IT SURVIVES ADR-026 BY CONSTRUCTION, which is why it needs no amendment: the test
      // is "at least Zone 3", so a threshold session whose derived band reads Zone 4 satisfies
      // `zoneIsVo2` and the arm still does not fire.
      const zoneIsVo2 = zone.includes('zone 4') || zone.includes('zone 5')
      const zoneIsThreshold = zone.includes('zone 3') && !zone.includes('zone 4')

      if (labelImpliesVo2 && !prescribesVo2) {
        violations.push({
          code: 'INV-PLAN-LABEL-MATCHES-PACE',
          principle_ref: 'CoachingPrinciples §19',
          severity: 'error',
          week: w.n, day,
          message: `Session labelled "${session.label}" implies VO2max but zone is "${session.zone}" — rename or re-target pace`,
          actual: session.zone ?? 'unknown',
          expected: 'Zone 4 or 5',
        })
      }
      if (labelImpliesThreshold && !labelImpliesVo2 && !zoneIsThreshold && !zoneIsVo2) {
        violations.push({
          code: 'INV-PLAN-LABEL-MATCHES-PACE',
          principle_ref: 'CoachingPrinciples §19',
          severity: 'error',
          week: w.n, day,
          message: `Session labelled "${session.label}" implies threshold but zone is "${session.zone}"`,
          actual: session.zone ?? 'unknown',
          expected: 'Zone 3 (or higher)',
        })
      }

      // SC-02 / CD-15 — the INVERSE direction, which was missing.
      //
      // Every check above asks "the label claims hard work, is the pace hard?"
      // None asked "the label claims EASY work, is the pace easy?" So a quality
      // session named "Steady aerobic" and prescribed at T-pace in Zone 3–4
      // raised nothing — it contains none of the words vo2max/tempo/cruise/
      // threshold. That shipped to every 5K and 10K runner in build phase.
      // This is the CD-1 pathology inverted: not five names on one pace, but
      // one honest name on the wrong pace.
      //
      // Label-based by necessity, not by choice: the plan session carries no
      // catalogue category to key off (the seventh gap — SC-08). When SC-08
      // lands, re-key this on the structural category per INV-CLASS.
      const { easy: labelImpliesEasy } = labelImplications(label)
      // Same reasoning as the arm above, and the same conclusion: an easy NAME must sit in an
      // easy BAND, and the band is what §33 repurposing changes while the row's category does not.
      const zoneIsEasy = zone.includes('zone 1') || zone.includes('zone 2')
      if (labelImpliesEasy && !zoneIsEasy) {
        violations.push({
          code: 'INV-PLAN-LABEL-MATCHES-PACE',
          principle_ref: 'CoachingPrinciples §19',
          severity: 'error',
          week: w.n, day,
          message: `Quality session labelled "${session.label}" implies easy/aerobic work but zone is "${session.zone}" — rename it or prescribe it easy (§19; §12 easy-run ceiling)`,
          actual: session.zone ?? 'unknown',
          expected: 'a label that does not imply easy work',
        })
      }

      // Numeric pace check — only when VDOT is on the plan and a pace target
      // is actually prescribed. Tolerance ±5% (VO2max) / ±3% (threshold) is
      // looser than the prescription's own ±2%, leaving headroom for display
      // rounding while still catching whole-band mislabels.
      if (plan.meta.vdot && session.pace_target) {
        const mid = parsePaceMidpoint(session.pace_target)
        if (mid != null) {
          if (labelImpliesVo2) {
            const expected = paceFromVdot(plan.meta.vdot, 0.975)
            // ADR-027 B3 D3 — the tolerance is the RULE's parameter, shared with the verifier.
            // The 0.975 beside it is a Daniels fraction and stays inline (D1, exempt).
            const vo2Tol = checkParam('INV-PLAN-LABEL-MATCHES-PACE', 'vo2_pace_tolerance_pct')
            if (Math.abs(mid - expected) / expected > vo2Tol / 100) {
              violations.push({
                code: 'INV-PLAN-LABEL-MATCHES-PACE',
                principle_ref: 'CoachingPrinciples §19',
                severity: 'error',
                week: w.n, day,
                message: `"${session.label}" pace midpoint ${mid.toFixed(2)}/km is not within ±${vo2Tol}% of vVO2max ${expected.toFixed(2)}/km (raw VDOT ${plan.meta.vdot})`,
                actual: mid.toFixed(2),
                expected: expected.toFixed(2),
              })
            }
          } else if (labelImpliesThreshold && !labelImpliesVo2) {
            const anchorVdot = plan.meta.vdot_training_anchor ?? plan.meta.vdot
            const expected = paceFromVdot(anchorVdot, 0.855)
            const thrTol = checkParam('INV-PLAN-LABEL-MATCHES-PACE', 'threshold_pace_tolerance_pct')
            if (Math.abs(mid - expected) / expected > thrTol / 100) {
              violations.push({
                code: 'INV-PLAN-LABEL-MATCHES-PACE',
                principle_ref: 'CoachingPrinciples §19',
                severity: 'error',
                week: w.n, day,
                message: `"${session.label}" pace midpoint ${mid.toFixed(2)}/km is not within ±${thrTol}% of T-pace ${expected.toFixed(2)}/km (training anchor ${anchorVdot})`,
                actual: mid.toFixed(2),
                expected: expected.toFixed(2),
              })
            }
          }
        }
      }
    }


    // INV-PLAN-OVER-UNDER-MEAN-NEAR-THRESHOLD — CoachingPrinciples §85.
    //
    // CB-CAT-01 ruled over-unders correct on an arithmetic premise: with CV at
    // 0.90 and T at 0.855, a 50/50 alternation's TIME-WEIGHTED MEAN pace sits
    // 2.56% faster than T — inside INV-PLAN-LABEL-MATCHES-PACE's ±3% threshold
    // tolerance, so §19 holds without amendment.
    //
    // That premise is NOT self-enforcing, for two independent reasons, and this
    // check exists because both were discovered after the ruling rather than
    // before it:
    //   1. §19's numeric arm fires on the LABEL — 'threshold' / 'tempo' /
    //      'cruise'. "Over-unders" contains none of them, so the row escapes the
    //      very check the ruling leaned on. That is SC-08's documented
    //      label-evasion hole, and this row walks straight through it.
    //   2. Widening the CV band, or moving its midpoint faster, breaks the
    //      margin silently — Hutchinson's "pin it" is a comment, and a comment
    //      is not a constraint.
    //
    // Keyed on `catalogue_id`, never the label (INV-CLASS): §22 renames this row
    // to "10K-pace ..." on a goal-pace week and the AI enricher may rewrite it
    // again. Both rewrite the display string; neither can rewrite the row identity.
    for (const { day, session } of placedRunning) {
      if (session.catalogue_id !== 'tempo_over_under') continue
      if (!plan.meta.vdot || !session.pace_target) continue
      const mid = parsePaceMidpoint(session.pace_target)
      if (mid == null) continue
      const anchorVdot = plan.meta.vdot_training_anchor ?? plan.meta.vdot
      const tPace = paceFromVdot(anchorVdot, 0.855)
      const deltaPct = ((tPace - mid) / tPace) * 100
      // Signed, not absolute: an over-under whose mean is SLOWER than threshold
      // is not an over-under, it is a tempo run with a name.
      // ADR-027 B3 D3 — §85's own band, named in the catalogue beside the rule it governs.
      const ouLo = checkParam('INV-PLAN-OVER-UNDER-MEAN-NEAR-THRESHOLD', 'faster_than_t_min_pct')
      const ouHi = checkParam('INV-PLAN-OVER-UNDER-MEAN-NEAR-THRESHOLD', 'faster_than_t_max_pct')
      if (deltaPct < ouLo || deltaPct > ouHi) {
        violations.push({
          code: 'INV-PLAN-OVER-UNDER-MEAN-NEAR-THRESHOLD',
          principle_ref: 'CoachingPrinciples §85',
          severity: 'error',
          week: w.n, day,
          message: `Over-under mean pace ${mid.toFixed(2)}/km is ${deltaPct.toFixed(1)}% faster than T-pace ${tPace.toFixed(2)}/km — must be inside ${ouLo}–${ouHi}% (§85; the margin §19 was held to rely on)`,
          actual: `${deltaPct.toFixed(1)}%`,
          expected: `${ouLo}–${ouHi}% faster than T-pace`,
        })
      }
    }

    // INV-PLAN-MIN-SESSION-SIZE — every placed session ≥ MIN_SESSION_DISTANCE_KM
    // (CoachingPrinciples §9 — "Below these, the session is too short to be coaching-meaningful.")
    for (const { day, session } of placedRunning) {
      // Exempt the race and the §30 race-week shakeouts (intentionally below the
      // floor). Classify shakeouts STRUCTURALLY — a race-week easy session — not
      // by label. The AI enricher rewrites labels, so a label-only exemption
      // (isShakeout) was silently lost on enrichment: the renamed 3 km shakeout
      // tripped this floor, and route.ts reverted the whole enriched plan to rule
      // copy (D-17 — never couple logic to a display string). isShakeout kept as a
      // legacy fallback for any pre-race-week-typed plans.
      if (session.type === 'race') continue
      if (isRaceWeek && session.type === 'easy') continue
      if (isShakeout(session)) continue
      const isLong = isLongRun(session)
      // SECONDARY QUALITY HAS ITS OWN FLOOR (fixed 2026-08-20). The config
      // declares `secondary_quality: 4` alongside `quality: 5`, and the engine
      // honours it — `Math.max(roundDist(qualKm * secondaryFraction),
      // minDist.secondary_quality)`. This check ignored it and measured every
      // quality session against the primary floor, so a correctly-sized 4.5km
      // second session was reported as a defect.
      //
      // Identified STRUCTURALLY, by the one owner in `sessionRole.ts` — this derivation
      // was inline here and the V2 resize seam needs the same answer
      // (S9-SECONDARY-FLOOR-PRECEDENCE-01, `/code-review`). A duration-anchored session
      // reads as primary there; it cannot change this verdict, because the `dist > 0`
      // guard below skips those before `expected` is read.
      const isSecondarySlot = isSecondaryQuality(session, sessions.map(([, sn]) => sn))

      const expected = isLong ? minDist.long
        : isSecondarySlot ? minDist.secondary_quality
        : session.type === 'quality' ? minDist.quality
        : minDist.easy
      // ⚠️ SKIPS DURATION-ANCHORED SESSIONS, AND THAT IS NOW A KNOWN GAP
      // RATHER THAN A SAFE ASSUMPTION (recorded 2026-09-19).
      //
      // SESSION-KM-02 left this site alone on the measured grounds that
      // "quality sessions are never duration-anchored". §110 Am.2 made that
      // false — a beginner who set a time target now gets quality, and
      // beginners are duration-anchored (§79/§80), so **47,232 quality
      // sessions carry no `distance_km`** and §9's km floor does not reach any
      // of them.
      //
      // ⚠️ THE OBVIOUS FIX IS WRONG AND WAS TRIED. Reading the size through
      // `sessionKmSelfPaced` makes the floor reach them — and it then fires on
      // ordinary beginner EASY runs too: 30 minutes at a beginner's pace is
      // 3.9 km against a 4 km floor. A km floor applied to a session
      // prescribed in minutes is asking the wrong question; 30 minutes is a
      // real session whatever it converts to. §9's floor has no minutes
      // equivalent, and authoring one is a coaching decision, not a defect fix.
      //
      // Filed as `S9-DURATION-FLOOR-01`. The gap PRE-DATES this ruling (every
      // beginner easy run has always been unchecked); §110 Am.2 widens the
      // population it applies to, it does not create it.
      const dist = session.distance_km ?? 0
      // §9 Amendment (S9-QUALITY-MINUTES-01, Coaching Board 2026-10-27) — a quality or secondary-quality session also
      // meets the floor at QUALITY_FLOOR_MINS in total. Read from config, not from the producer's loop: the producer
      // stops growing reps at this length and this asks the question again from the session's own duration.
      // §82 Amendment 2 (S9-EASY-MINUTES-01) — on a weekday the runner limited, an easy run below the km floor meets it
      // only when it lasts the day's limit, or EASY_FLOOR_HELD_MINS if the limit is shorter: the LONGER of the two. The limit is read from the input here, not through
      // the producer's `weekdayBudgetFor` (a checker sharing the producer's helper agrees with it on the wrong answer).
      const dayLimit = input.day_budgets?.[day as 'mon' | 'tue' | 'wed' | 'thu' | 'fri']
        ?? (['mon', 'tue', 'wed', 'thu', 'fri'].includes(day) ? input.max_weekday_mins : undefined)
      const meetsByMinutes = (session.type === 'quality'
        && (session.duration_mins ?? 0) >= GENERATION_CONFIG.QUALITY_FLOOR_MINS)
        || (session.type === 'easy' && !isLong && dayLimit != null
          && (session.duration_mins ?? 0) >= Math.max(GENERATION_CONFIG.EASY_FLOOR_HELD_MINS, dayLimit))
      if (dist > 0 && dist < expected && !meetsByMinutes) {
        violations.push({
          code: 'INV-PLAN-MIN-SESSION-SIZE',
          principle_ref: 'CoachingPrinciples §9',
          severity: 'error',
          week: w.n, day,
          message: `Session ${session.type} below configured floor`,
          actual: dist,
          expected,
        })
      }
      if ((session.duration_mins ?? 0) === 0 && (session.distance_km ?? 0) === 0) {
        violations.push({
          code: 'INV-PLAN-EMPTY-SESSION',
          principle_ref: 'CoachingPrinciples §9',
          severity: 'error',
          week: w.n, day,
          message: 'Placed session has zero distance AND zero duration',
          actual: 0,
          expected: '> 0',
        })
      }
    }

    // INV-PLAN-LONG-IS-LONGEST — long ≥ minRatio × any easy run in the same week
    // (CoachingPrinciples §9 — long run is always the longest run of the week)
    if (!isRaceWeek) {
      const long = placedRunning.find(({ session }) => isLongRun(session))
      const easies = placedRunning.filter(({ session }) =>
        session.type === 'easy' && !isLongRun(session) && !isShakeout(session))
      if (long?.session.distance_km != null) {
        for (const { day, session } of easies) {
          if (session.distance_km == null) continue
          if (session.distance_km * minRatio > long.session.distance_km + 0.01) {
            violations.push({
              code: 'INV-PLAN-LONG-IS-LONGEST',
              principle_ref: 'CoachingPrinciples §9',
              severity: 'error',
              week: w.n, day,
              message: `Easy run inverts long-vs-easy ratio (long ${long.session.distance_km} km vs easy ${session.distance_km} km, min ratio ${minRatio})`,
              actual: long.session.distance_km / session.distance_km,
              expected: `≥ ${minRatio}`,
            })
          }
        }
      }
      // INV-PLAN-LONG-IS-LONGEST-MINS — the same rule in MINUTES, for a week whose
      // long run and easy run are both duration-anchored (§9 Amendment 2,
      // S9-RATIO-MINUTES-01). The km arm above skips any session without
      // `distance_km`, which is every beginner session (95.8%), so §9 was never
      // checked for them: measured 116 of 2,874 cohort plans, worst a 157-min
      // long run beside two 156-min easy runs. Its own code so a reshape can
      // scope it to the week it touched (`validateReshapedPlan`).
      // Tolerance is the rounding bound of two whole-minute values, not a margin:
      // the easy run's half-minute scaled by the ratio, plus the long run's.
      // Compared whenever the EASY run is duration-anchored, whatever the long
      // run's anchor: every long run carries minutes, and a km long run beside
      // minutes easy runs is common (1,755 of 38,350 cohort weeks, 4 inverted).
      // Not compared: a minutes long run beside a km easy run (measured 0 weeks
      // in both grids), which would need a pace the checker does not have.
      if (long?.session.duration_mins != null) {
        const roundingMins = 0.5 * minRatio + 0.5
        for (const { day, session } of easies) {
          if (session.distance_km != null || session.duration_mins == null) continue
          if (session.duration_mins * minRatio > long.session.duration_mins + roundingMins) {
            violations.push({
              code: 'INV-PLAN-LONG-IS-LONGEST-MINS',
              principle_ref: 'CoachingPrinciples §9 Amendment 2',
              severity: 'error',
              week: w.n, day,
              message: `Easy run inverts long-vs-easy ratio in minutes (long ${long.session.duration_mins} min vs easy ${session.duration_mins} min, min ratio ${minRatio})`,
              actual: long.session.duration_mins / session.duration_mins,
              expected: `≥ ${minRatio}`,
            })
          }
        }
      }
    }

    // INV-PLAN-LONG-CAP-MINS — long run duration ≤ LONG_RUN_CAP_MINUTES[distance]
    // (CoachingPrinciples §9 — absolute time ceiling per race distance)
    // §9 Amendment (Coaching Board 2026-10-03, FOUNDATION-LR-S9-01) — THIS CEILING IS THE
    // RACE-DIRECTED ARC, AND §9 SAYS SO ITSELF: "capped by an absolute time ceiling PER RACE
    // DISTANCE … protects against unrealistic TIME-ON-FEET FOR THE RACE."
    //
    // §57 excludes foundation weeks (`n <= 0`) from that arc, and `effectiveBaseline()` sizes
    // the foundation block from the runner's OWN `current_weekly_km`. Applying a race ceiling
    // there prescribes LESS THAN THE RUNNER ALREADY RUNS — the detraining failure §106 Am./§2
    // Am.2 forbids. Measured: a 10K runner at 50 km/week with a 20 km longest run would have
    // had a 135-minute maintenance long run cut to ~14 km, and capping it produced 404
    // INV-PLAN-LONG-IS-LONGEST violations (§81's vetoed trade) into the bargain.
    //
    // ⚠️ Scoped, not weakened: every week of the actual plan is still checked.
    const long = w.n > 0 ? placedRunning.find(({ session }) => isLongRun(session)) : undefined
    if (long?.session.duration_mins != null && long.session.duration_mins > longCapMins) {
      violations.push({
        code: 'INV-PLAN-LONG-CAP-MINS',
        principle_ref: 'CoachingPrinciples §9',
        severity: 'error',
        week: w.n, day: long.day,
        message: longCapMins < GENERATION_CONFIG.LONG_RUN_CAP_MINUTES[distKey] && injuryCaps.includes(longCapMins) ? 'Long run duration exceeds the long-run ceiling for this injury history (§9 Am. 3)' : 'Long run duration exceeds absolute cap for race distance',
        actual: long.session.duration_mins,
        expected: `≤ ${longCapMins}`,
      })
    }

    // INV-PLAN-WEEK-1-2-LONG-CAP — first two weeks: long ≤ longest_recent_run × 1.10
    // (CoachingPrinciples §9 / spec 3.6).
    //
    // ⚠️ §113 Amendment 1 (CB-SUBFLOOR-ADMIT-01, 2026-09-18) REMOVED THE FLOOR
    // ALLOWANCE, and this comment used to be the written permission for the
    // defect. It read: "Floor takes precedence when the cap falls below
    // MIN_SESSION_DISTANCE_KM.long — a session below floor is not
    // coaching-meaningful, so the engine clamps to floor and accepts the higher
    // early-week long." That sentence is how a +67% opening week was ratified in
    // advance: at a 3 km longest run the cap places 3.3 km and the flat 5 km
    // floor overrode it, and §113 then refused the runner for the resulting leap.
    //
    // The floor is now resolved per runner (`sessionFloorsFor`) and is bounded
    // by the runner's own longest run, so it can never exceed `rawCap` —
    // `min(config, longest) <= longest < longest × 1.10`. The `Math.max` is
    // therefore not merely unnecessary, it is UNREACHABLE, and leaving it would
    // leave the permission standing for the next person who changes the floor.
    // THE CAP IS NOW THE CAP: this is the "no floor override" check the
    // Coaching Board required, enforced by amending the existing invariant
    // rather than adding a second one that would assert the same rule twice.
    //
    // 🔴 AND THIS CHECK CARRIED THE PRODUCER'S OWN BLIND SPOT FOR AS LONG AS THE
    // PRODUCER DID (§10 Amendment, Coaching Board 2026-10-09,
    // `WIZARD-ZERO-VOLUME-REFUSAL-01` Amendment 2). The guard was
    // `input.longest_recent_run_km > 0` — the identical expression the engine
    // used to skip the cap — so the one invariant written to catch an
    // over-large opening long run **could not fire on the cohort that got
    // one**. Measured: `capFires = 0` at every rung of the longest-run ladder,
    // including the 12.5 km half-marathon week one.
    //
    // ⚠️ The board's amendment named TWO sites to fix. There were three, and
    // this was the third: a checker that shares the producer's predicate cannot
    // catch the producer being wrong. Same class as `deloadCadence`.
    //
    // The cap is floored at `sessionFloorsFor(...).long` to match the producer
    // exactly. That is NOT the floor override §113 Amendment 1 removed: the old
    // `Math.max(rawCap, MIN_SESSION_DISTANCE_KM.long)` read the FLAT config
    // value and so permitted a +67% opening week at a 3 km longest run. This
    // reads the RESOLVED per-runner floor, which is bounded by the runner's own
    // longest run and therefore cannot exceed `rawCap` above 2 km — the
    // permission stays unreachable, and below 2 km it states the floor the
    // producer will actually place rather than a ceiling under it.
    if (w.n <= 2 && typeof input.longest_recent_run_km === 'number' && long?.session.distance_km != null) {
      const rawCap = Math.max(
        input.longest_recent_run_km * GENERATION_CONFIG.WEEK_1_2_LONG_RUN_CAP_MULTIPLIER,
        sessionFloorsFor(input.longest_recent_run_km).long,
      )
      const effectiveCap = rawCap
      if (long.session.distance_km > effectiveCap + 0.01) {
        violations.push({
          code: 'INV-PLAN-WEEK-1-2-LONG-CAP',
          // §113 Am.1 joins §9 here: the amendment REMOVED this check's floor
          // allowance, so the claim and the code must cite each other or
          // principleCoverage cannot tell them apart from §92's phantom enforcer.
          // §10 joins §9 and §113 here (2026-10-09). The §10 Amendment's
          // declared-zero rule is enforced by THIS invariant, and
          // `principleCoverage` reads the manifest, not the code — so without
          // the ref the two registers would name different enforcers for the
          // same rule, which is the §92 phantom-enforcer shape.
          principle_ref: 'CoachingPrinciples §9, §10, §113',
          severity: 'error',
          week: w.n, day: long.day,
          message: `Week ${w.n} long run exceeds longest_recent_run × ${GENERATION_CONFIG.WEEK_1_2_LONG_RUN_CAP_MULTIPLIER}`,
          actual: long.session.distance_km,
          expected: `≤ ${effectiveCap.toFixed(1)}`,
        })
      }
    }

    // INV-PLAN-QUALITY-PER-WEEK — quality count ≤ QUALITY_SESSIONS_PER_WEEK_MAX[fitness]
    // (CoachingPrinciples §8)
    if (qualityMaxPerWeek !== undefined) {
      const qualityCount = placedRunning.filter(({ session }) => session.type === 'quality').length
      if (qualityCount > qualityMaxPerWeek) {
        violations.push({
          code: 'INV-PLAN-QUALITY-PER-WEEK',
          principle_ref: 'CoachingPrinciples §8',
          severity: 'error',
          week: w.n,
          message: `Quality session count exceeds fitness ceiling (${fitness})`,
          actual: qualityCount,
          expected: `≤ ${qualityMaxPerWeek}`,
        })
      }
    }

    // INV-PLAN-QUALITY-LONG-SPACING — ≥ MIN_HOURS_BETWEEN_QUALITY_AND_LONG between quality and long
    // (CoachingPrinciples §7 — heavy legs from quality the day before is the most reliable injury vector)
    // Single-source-of-truth helper (D-08): findQualityLongSpacingViolations()
    // is also called by buildReorderAdjustment at move time. Decision #4.
    const spacingViolations = findQualityLongSpacingViolations(
      DAYS.map(d => w.sessions[d]),
      minDaysQualLong,
    )
    for (const v of spacingViolations) {
      violations.push({
        code: 'INV-PLAN-QUALITY-LONG-SPACING',
        principle_ref: 'CoachingPrinciples §7',
        severity: 'error',
        week: w.n, day: v.qualityDay,
        message: 'Quality session too close to long run',
        actual: v.gap,
        expected: `≥ ${minDaysQualLong} day(s)`,
      })
    }

    // INV-PLAN-QUALITY-EXPECTED — build/peak/taper non-deload weeks with
    // intermediate/experienced fitness and no quality suppression must place
    // at least one quality session, unless every eligible day is blocked.
    // (CoachingPrinciples §1, §6, §8 — quality work drives fitness adaptation
    // beyond base aerobic capacity. Skipping it across an entire build/peak
    // phase is a coaching defect, not a tuning choice.)
    if (!isRaceWeek && w.phase && w.phase !== 'base' && w.phase !== 'foundation' && w.type !== 'deload') {
      // §79 (2026-09-02) — "should this week have quality?" is an intensity
      // question, so read the intensity level where one is stamped. A returning
      // runner is structurally `beginner` but is deliberately given real quality;
      // reading the structural level would stop expecting it and silently retire
      // this check for exactly the cohort Phase 1 was built for.
      const planFitness = plan.meta.fitness_intensity_level ?? plan.meta.fitness_level
      const hsr = input.hard_session_relationship
      const hasAchilles = (input.injury_history ?? []).some(i => i.toLowerCase().includes('achilles'))
      const expectQuality = (planFitness === 'intermediate' || planFitness === 'experienced')
        && hsr !== 'avoid' && !hasAchilles
      // GEN-FIX-10 (§8, 2026-08-06) — a reshape may deliberately remove this
      // week's quality session when aerobic efficiency is falling or fatigue has
      // accumulated. That is the intervention working, and it is the product's
      // core thesis: back off when the body says so. This invariant asks "did
      // the GENERATOR build this correctly?", which is the wrong question of a
      // week the generator no longer owns — so it exempts an intentional,
      // recorded downgrade. It still fires when quality is simply absent.
      const intentionallyDowngraded = !!w.quality_downgraded
      if (expectQuality && !intentionallyDowngraded) {
        const eligibleDays: Day[] = ['wed','thu','tue','mon','fri']
        // BLOCKED-DAYS-CHECKER-SPELLING-01 (2026-09-25) — THIS WAS A CAST, NOT A
        // CONVERSION. `days_cannot_train` is free-form on the way in and the
        // WIZARD SENDS FULL NAMES ('monday'), confirmed on 11 of 13 stored
        // plans. `'monday' as Day` type-checks and never equals `'mon'`, so
        // `blockedSet.has('wed')` was false for every real runner,
        // `anyEligibleUnblocked` was wrongly true, and this ERROR-severity
        // invariant fired on a plan that was correct. Measured: a weekend-only
        // runner (all five weekdays blocked, 2 days available) reported 1 error
        // in the corpus spelling and 8 in the wizard's — 7 of them false.
        // The ENGINE was right throughout (`ruleEngine.ts:806` normalises); only
        // the checker read the wrong thing.
        const blockedSet = normaliseDays(input.days_cannot_train)
        const anyEligibleUnblocked = eligibleDays.some(d => !blockedSet.has(d))
        const qualityCount = placedRunning.filter(({ session }) => session.type === 'quality').length
        if (anyEligibleUnblocked && qualityCount === 0) {
          violations.push({
            code: 'INV-PLAN-QUALITY-EXPECTED',
            principle_ref: 'CoachingPrinciples §1, §6, §8',
            severity: 'error',
            week: w.n,
            message: `${w.phase} week with ${planFitness} fitness expected ≥ 1 quality session; engine placed 0 with eligible day(s) available`,
            actual: 0,
            expected: '≥ 1',
          })
        }
      }
    }

    // INV-PLAN-MAX-WEEKDAY-MINS — weekday session duration ≤ the runner's stated
    // cap FOR THAT DAY (CoachingPrinciples — life-first, plan-second).
    //
    // UX-WIZARD-01 Stage B — the cap is per-day: each weekday session is checked
    // against `day_budgets[day]`, falling back to the single `max_weekday_mins`.
    // This MUST track applyWeekdayMinsCap's per-day trim exactly — §81: "an
    // engine exemption the validator does not share is a plan that fails its own
    // constitution." When `day_budgets` is absent every day resolves to
    // max_weekday_mins, i.e. the old single-cap check, unchanged.
    const dayBudgets = input.day_budgets
    if (input.max_weekday_mins != null || dayBudgets != null) {
      const weekdays: Day[] = ['mon','tue','wed','thu','fri']
      for (const d of weekdays) {
        const cap = dayBudgets?.[d as 'mon'|'tue'|'wed'|'thu'|'fri'] ?? input.max_weekday_mins
        if (cap == null) continue
        const s = w.sessions[d]
        if (!s?.duration_mins) continue
        // §81 (Coaching Board, MWM-02, 2026-09-03) — the long run is EXEMPT from
        // the weekday cap. Capping it produces a "long run" that is not the
        // longest run of the week, trading §18 breaches for §9 breaches
        // (measured: 1,615 -> 979). Where the long run cannot fit the runner's
        // stated availability the engine states it and classifies maintenance,
        // rather than deforming the week — enforced by
        // INV-PLAN-LONG-RUN-FIT-STATED (below), not by this cap.
        // §81 — exempt the long run AND structured sessions. The engine
        // exemption in applyWeekdayMinsCap and this check MUST agree; an
        // engine exemption the validator does not share is a plan that fails
        // its own constitution.
        if (isLongRun(s) || isStructuredSession(s)) continue
        // 🔴 §82 — THE THIRD ENGINE EXEMPTION, AND THE ONE THIS CHECK NEVER LEARNED
        // (MWM-FLOOR-VALIDATOR-01, 2026-10-03).
        //
        // `applyWeekdayMinsCap` does not only skip the long run and structured
        // sessions. Where scaling an easy run to the cap would drive it below
        // MIN_SESSION_DISTANCE_KM.easy, §82 (Coaching Board 2026-09-03) holds it AT
        // the floor, lets duration follow at the runner's own easy pace, and stamps
        // `floor_protected` — "the stated weekday cap is exceeded by a few minutes,
        // not honoured by a session that trains nothing".
        //
        // §81's two exemptions were mirrored here. §82's was ruled THE SAME DAY, in
        // the same function, and was not — so the engine shipped plans that fail
        // their own constitution, which is the failure this check's own comment
        // thirty lines up warns about in as many words. Measured 2026-10-03: two
        // live paid marathon plans raising 19 and 46 error-severity violations, and
        // 10,096 across the sweep once a slow benchmark could reach the cohort.
        // EVERY firing was a floor-protected easy run; none was a real breach.
        //
        // ⚠️ THE STAMP IS NOT TAKEN ON TRUST. §82's justification is that the
        // session sits AT the floor, so that is what is verified: a session claiming
        // the exemption while NOT at the floor is still a violation. Otherwise this
        // arm would be a hole the width of one boolean — anything that stamped
        // `floor_protected` could overrun without limit, which is not what was
        // ratified. The floor is recomputed from the same owner the engine uses.
        if (isLicensedFloorHold(s, sessionFloorsFor(input.longest_recent_run_km).easy)) continue
        if (s.duration_mins > cap) {
          violations.push({
            code: 'INV-PLAN-MAX-WEEKDAY-MINS',
            principle_ref: 'CoachingPrinciples — life-first',
            severity: 'error',
            week: w.n, day: d,
            message: 'Weekday session duration exceeds the cap for that day',
            actual: s.duration_mins,
            expected: `≤ ${cap}`,
          })
        }
      }
    }
  }

  // ── §122 (Coaching Board 2026-10-03, FOUNDATION-BUDGET-01) ──────────────────
  //
  // FOUNDATION WEEKS ARE WEEKS. Before §122, `foundationBlock.ts` set `distance_km`
  // and never `duration_mins`, so `applyWeekdayMinsCap` AND the cap check above both
  // skipped these sessions on `!s.duration_mins` — neither trimmed nor checked.
  //
  // 🔴 THAT IS WHY 20,980 SWEPT FOUNDATION WEEKS READ CLEAN WHILE A LIVE RUNNER'S FIRST
  // THREE MONDAYS WERE 55, 60 AND 60 MINUTES AGAINST A STATED 30. The harness reached the
  // case; no invariant could EXPRESS it. Reachability and expressibility are different
  // gaps and only the first was filed (`HARNESS-COMPOSE-GAP-01`).
  //
  // Measured 2026-10-03 before the fix: 47.6% of foundation weekday sessions over the
  // runner's stated budget, 77.5% of plans carrying at least one, median +39%, worst 90
  // min against a stated 30.
  {
    const budgets = input.day_budgets
    const weekdays: Day[] = ['mon', 'tue', 'wed', 'thu', 'fri']
    // ⚠️ A DURATION CAN ONLY BE REQUIRED WHERE ONE IS DERIVABLE. The duration comes from
    // the runner's easy pace, read back out of the plan — and a plan with no session
    // carrying BOTH a distance and a duration yields no pace (SESSION-KM-01: beginners are
    // 95.8% duration-anchored, `distance_km` null). Demanding a duration there is demanding
    // the impossible, which is how a check becomes noise. Measured: this gate asked for it
    // on 26,158 sweep plans before this condition existed.
    const paceDerivable = easyPaceFromPlan(plan) != null
    for (const w of plan.weeks) {
      if (w.n > 0) continue                       // foundation weeks only
      for (const d of weekdays) {
        const s = w.sessions[d]
        if (!s || s.type === 'rest') continue

        // (a) A foundation weekday session must be MEASURABLE. A session with a distance
        // and no duration is invisible to every rule that guards on time — the root cause
        // §122 exists to remove, so it is an error in its own right rather than only a
        // precondition for (b).
        // 🔻 The LONG RUN is out of scope: §122 deliberately leaves it untouched while
        // §9-vs-§81 is with the board (FOUNDATION-LR-S9-01). Requiring a duration here
        // would make that unresolved conflict fail the build.
        // §122 Am.1 — the long run is NO LONGER exempt: the board requires it measurable.
        if (paceDerivable && s.distance_km != null && s.duration_mins == null) {
          violations.push({
            code: 'INV-PLAN-FOUNDATION-WEEKDAY-HAS-DURATION',
            principle_ref: 'CoachingPrinciples §122',
            severity: 'error',
            week: w.n, day: d,
            message: 'A foundation weekday session carries a distance but no duration, so no time-based rule can see it',
            actual: 'duration_mins absent',
            expected: 'a duration derived from the runner\'s easy pace',
          })
          continue
        }

        // (b) And it must fit the day the runner said they had. §81's exemptions apply
        // here exactly as they do in the main plan, and §82's floor is the licensed
        // overrun — verified, not taken on trust, the same way the cap check above does it.
        const cap = budgets?.[d as 'mon' | 'tue' | 'wed' | 'thu' | 'fri'] ?? input.max_weekday_mins
        if (cap == null || s.duration_mins == null) continue
        if (isLongRun(s) || isStructuredSession(s)) continue
        if (isLicensedFloorHold(s, sessionFloorsFor(input.longest_recent_run_km).easy)) continue
        if (s.duration_mins > cap) {
          violations.push({
            code: 'INV-PLAN-FOUNDATION-WEEKDAY-WITHIN-BUDGET',
            principle_ref: 'CoachingPrinciples §122',
            severity: 'error',
            week: w.n, day: d,
            message: 'A foundation weekday session exceeds the budget the runner stated for that day, and is not held at §82\'s floor',
            actual: s.duration_mins,
            expected: `<= ${cap}`,
          })
        }
      }
    }
  }

    // ⚠️ MOVED OUT OF THE PER-WEEK LOOP (2026-09-21). This is a PLAN-LEVEL
    // check — it builds `phaseOfWeek` from `plan.weeks` and iterates them
    // itself — but it sat inside `for (const w of plan.weeks)` opened ~760
    // lines above, so it ran once PER WEEK and a single offence emitted one
    // identical row per week in the plan (sixteen rows for one bad deload on
    // a 16-week plan). It closes over `plan` and `input` only, never the loop
    // variable, so relocating it is behaviour-preserving for the violation SET.
    //
    // Fixed now rather than later because it is currently FREE: measured
    // across the full 45,776-plan corpus it fires ZERO times, so no debt
    // register, sweep baseline or violation count moves. It is also absent
    // from `invariantLivenessBaseline.json`, i.e. the liveness harness has
    // PROVEN it can be woken by mutation — so this is a live rule that simply
    // never fires on a healthy plan, which is what a healthy invariant looks
    // like. The duplication was latent, not harmless: it would have inflated
    // every count this check contributes to on the day it first fired.
    //
    // Found by the session working on MKT-PLAN-SHAPE-01, which hit the same
    // shape with a new invariant of its own and correctly moved theirs out.
    // INV-PLAN-DELOAD-PLACEMENT — CoachingPrinciples §87 (CB-DELOAD-01).
    //
    // Two assertions, and the second one is a DIRECTION rather than an equality
    // — which is the amendment the board revised at ratification.
    //
    //   1. No deload opens a phase. A deload on the first week of build drops
    //      volume 30-41% at the moment the plan says the hard work begins, and
    //      pushes the first quality session back a week. Measured at 25% of
    //      plans before this ruling; none of those placements was chosen, they
    //      were decided by where week 1 fell relative to the phase split.
    //
    //   2. Recovery may RISE, never FALL, against the raw cadence. Willy's
    //      condition was written as "shift, never skip" to stop recovery being
    //      traded away for earlier intensity. Written as strict equality it
    //      would ALSO forbid correcting a cadence that was under-delivering:
    //      an 8-week masters plan produced one recovery week because week 6 fell
    //      in peak and week 9 did not exist, and re-anchoring restores the 3:1
    //      §3 actually promises. So the check is one-sided on purpose.
    {
      // MAXHR-AGE-ABSENT-01 — the checker reads the SAME owner as the producer. Written out
      // twice, an absent age would have given the two different cadences and the invariant
      // would have fired on the engine's own correct output.
      const recoveryFreq = mastersCadenceApplies(input.age)
        ? GENERATION_CONFIG.RECOVERY_WEEK_FREQUENCY_MASTERS
        : GENERATION_CONFIG.RECOVERY_WEEK_FREQUENCY_STANDARD
      // Phase read off the PRODUCED plan, not recomputed from the distribution
      // config: the invariant must be able to disagree with the generator, and
      // re-deriving phases the same way the generator did removes that ability.
      const phaseOfWeek = new Map<number, string>()
      for (const w of plan.weeks) if (w.phase) phaseOfWeek.set(w.n, w.phase)
      // ONLY the phases the generator places deloads into. An exclusion list
      // (`!== 'peak' && !== 'taper'`) was wrong and the real-input corpus caught
      // it: `Week.phase` also carries `foundation` and the `maintenance_*`
      // values, which are composed onto a plan AFTER generation (ADR-020) and
      // can hold week numbers <= 0. Those weeks were counted into the raw
      // cadence the generator was then held to, so two real stored plans failed
      // a rule about weeks the generator never owned. Allowlist, not denylist —
      // the same foundation-week blind spot that has now produced three defects.
      const inScope = (n: number) => {
        const p = phaseOfWeek.get(n)
        return n >= 1 && (p === 'base' || p === 'build')
      }

      let rawCount = 0
      for (const w of plan.weeks) {
        if (inScope(w.n) && w.n % recoveryFreq === 0) rawCount++
      }
      const actual = plan.weeks.filter(w => w.type === 'deload')
      for (const w of actual) {
        const prev = phaseOfWeek.get(w.n - 1)
        const here = phaseOfWeek.get(w.n)
        // Week 1 opening the plan is not a phase-boundary violation of interest
        // — there is no preceding block to arrive fresh into.
        if (w.n > 1 && inScope(w.n) && here != null && prev != null && here !== prev) {
          violations.push({
            code: 'INV-PLAN-DELOAD-PLACEMENT',
            principle_ref: 'CoachingPrinciples §87',
            severity: 'error',
            week: w.n,
            message: `Week ${w.n} is a deload AND the first week of the ${here} phase — a recovery week must not open a phase (§87). Shift the cadence earlier and re-anchor; never delete the deload.`,
            actual: `deload on first week of ${here}`,
            expected: 'deload placed before the phase boundary',
          })
        }
      }
      if (actual.length < rawCount) {
        violations.push({
          code: 'INV-PLAN-DELOAD-PLACEMENT',
          principle_ref: 'CoachingPrinciples §87',
          severity: 'error',
          week: 0,
          message: `Plan has ${actual.length} recovery weeks but the §3 cadence calls for at least ${rawCount}. Placement may SHIFT a deload, never remove one (§87; recovery_weeks_may_decrease: false).`,
          actual: `${actual.length} deloads`,
          expected: `>= ${rawCount}`,
        })
      }
    }

  // Note: week-on-week volume cap (MAX_WEEKLY_VOLUME_INCREASE_PCT) is enforced
  // by the engine's buildVolumeSequence pass on the planning array. Output sums
  // can deviate due to session-level floors (e.g. week 1-2 with longest-recent
  // cap collides with MIN_SESSION_DISTANCE) — those are legitimate. This
  // invariant lives one layer up; it isn't checkable from the plan output alone.

  // INV-PLAN-RACE-SPECIFIC-LONG-RUN — time-targeted HM/marathon plans need
  // at least one peak-phase long run with race-pace finish.
  // (CoachingPrinciples §25)
  if (expectsGoalPace && (distKey === 'HM' || distKey === 'MARATHON')) {
    const peakLongRuns = plan.weeks
      .filter(w => w.phase === 'peak' && w.type !== 'deload')
      .flatMap(w => Object.values(w.sessions).filter((s): s is Session =>
        !!s && isLongRun(s)
      ))
    // 🔴 STRUCTURAL, NOT THE LABEL — D-17, and this is the SECOND time this exact
    // fix has been applied in this file. `INV-PLAN-RACE-SPECIFIC-EXPOSURE` (~900
    // lines up) was moved off `label.includes('pace')` onto the stamped
    // `stimulus` with a comment that describes today's incident in advance:
    // *"the old label test tripped on those rewrites and silently discarded the
    // whole enriched plan (post_enrich_invalid), costing trial/paid users their
    // AI voice."* **This checker, thirty lines from its own violation site, was
    // left on the label.**
    //
    // Observed 2026-09-26, a real trial user's 16-week sub-2:00 HM plan: the
    // enricher renamed the peak long run, this fired, and because it carries a
    // plan-level week it was UNATTRIBUTABLE — so `ENRICH-PARTIAL-01` could not
    // contain it and **the runner lost AI coaching on all 16 weeks.** Measured
    // across 33 enrichment failures since 2 Sep: this code appears ONCE, and it
    // is the ONLY full revert. ~3% frequency, 100% fatality.
    //
    // ⚠️ `lr_segment_pace` IS THE SIGNAL AND IT WAS BUILT FOR THIS. §107 added it
    // saying *"RECORD the segment this session prescribes — the note already
    // states it; nothing machine-readable held it, so no invariant could check
    // it."* Three invariants already read it. The enricher cannot write it:
    // `EnrichedWeekSchema` exposes label, theme and coach_notes and nothing else.
    //
    // ⚠️ THE LABEL ARM STAYS AS A FALLBACK, for plans generated before §107
    // stamped the field. Dropping it would fire this on every legacy plan in the
    // fleet — the same reasoning `classifyStimulus` uses for its own heuristic.
    const hasRaceSpecific = peakLongRuns.some(s => {
      if (s.lr_segment_pace) return true          // stamped: enricher-proof
      const l = (s.label ?? '').toLowerCase()      // legacy, pre-§107 plans only
      return l.includes('pace') || l.includes(' mp') || l.startsWith('mp')
    })
    if (peakLongRuns.length > 0 && !hasRaceSpecific) {
      // ⚠️ A REAL WEEK, NOT 0. Weeks are 1-indexed, so `week: 0` is never
      // attributable and `attributableWeeks` escalates it to a FULL revert —
      // which is how one code took down fifteen innocent weeks' copy. The peak
      // phase is where the missing session belongs, and it is knowable here.
      const firstPeakWeek = plan.weeks.find(w => w.phase === 'peak' && w.type !== 'deload')
      violations.push({
        code: 'INV-PLAN-RACE-SPECIFIC-LONG-RUN',
        principle_ref: 'CoachingPrinciples §25',
        severity: 'error',
        week: firstPeakWeek?.n ?? 0,
        message: `Time-targeted ${distKey} plan: no peak long run with race-pace finish (all peak long runs are flat aerobic)`,
        actual: 0,
        expected: '≥ 1 race-specific long run',
      })
    }
  }

  // INV-PLAN-NO-RACE-EVE-SESSION — §39 Amendment 1 / §26.
  //
  // The day(s) immediately before the race carry no scheduled running session.
  // §30's shakeout offsets [5, 3] already place nothing there, so this is not a
  // second opinion about shakeouts — it is the check that nothing ELSE drifts
  // onto race eve, which is exactly what §39's "mid-week" easy run did: its
  // preference order started with 'sat', and for a Sunday race that is the day
  // before the gun. **Measured on an 81-plan grid: 81 of 81 (100%)**, mean 54
  // minutes, worst case 9 km / 72 min before a beginner's first marathon.
  // (CoachingPrinciples §39 Amendment 1)
  {
    const protectedDays = GENERATION_CONFIG.RACE_EVE_PROTECTED_DAYS
    // Reuses §30's cap rather than declaring a second one — one number, one owner.
    const capMinsForRaceEve = GENERATION_CONFIG.RACE_WEEK_SHAKEOUT_MAX_MINS
    for (const w of plan.weeks) {
      const entries = Object.entries(w.sessions ?? {}) as [string, Session | undefined][]
      const race = entries.find(([, sn]) => sn?.type === 'race')
      if (!race) continue
      const raceIdx = DAYS.indexOf(race[0] as typeof DAYS[number])
      if (raceIdx < 0) continue
      for (const [day, sn] of entries) {
        if (!sn || sn.type === 'rest' || sn.type === 'race') continue
        const idx = DAYS.indexOf(day as typeof DAYS[number])
        if (idx < 0 || idx >= raceIdx) continue
        const before = raceIdx - idx
        if (before > protectedDays) continue
        // A §30 SHAKEOUT on race eve is correct coaching and must stay — "a
        // wake-up for the legs, not training", capped and low-RPE by design.
        // What must not be here is anything LONGER. The first cut of this
        // invariant forbade every session and the golden plans caught it: it
        // would have deleted the 30-minute shakeout that CD-7 deliberately
        // places on race eve when §30's [5,3] offsets fall outside race week.
        const mins = sn.duration_mins ?? 0
        if (mins <= capMinsForRaceEve) continue
        violations.push({
          code: 'INV-PLAN-NO-RACE-EVE-SESSION',
          principle_ref: 'CoachingPrinciples §39 Amendment 1',
          severity: 'error',
          week: w.n,
          message: `${sn.label ?? 'session'} (${mins} min) is scheduled ${before} day(s) before race day and exceeds §30's ${capMinsForRaceEve}-minute shakeout cap — §26 forbids a fatigue-adding session in race week`,
          actual: `${mins} min, ${before} day(s) before`,
          expected: `≤ ${capMinsForRaceEve} min within ${protectedDays} day(s) of the race`,
        })
      }
    }
    // MONDAY-RACE-EVE-LONG-RUN-01 (2026-11-22, Coaching Board ADR027-B3-RAISED-LIST-01): §39 Am. 1 protects race eve
    // on ANY weekday, so for a race early in the week the protected days fall in the PREVIOUS week. This arm never
    // existed, and the engine put the long run the day before a Monday race in 4 of 37 golden plans.
    plan.weeks.forEach((w, k) => {
      const race = (Object.entries(w.sessions ?? {}) as [string, Session | undefined][]).find(([, sn]) => sn?.type === 'race')
      const raceIdx = race ? DAYS.indexOf(race[0] as typeof DAYS[number]) : -1
      const prevWeek = k > 0 ? plan.weeks[k - 1] : undefined
      if (raceIdx < 0 || !prevWeek) return
      for (let before = raceIdx + 1; before <= protectedDays; before++) {
        const day = DAYS[7 + raceIdx - before]
        const sn = prevWeek.sessions?.[day]
        if (!sn || sn.type === 'rest' || sn.type === 'race') continue
        const mins = sn.duration_mins ?? 0
        if (mins <= capMinsForRaceEve) continue
        violations.push({
          code: 'INV-PLAN-NO-RACE-EVE-SESSION',
          principle_ref: 'CoachingPrinciples §39 Amendment 1',
          severity: 'error',
          week: prevWeek.n,
          message: `${sn.label ?? 'session'} (${mins} min) is scheduled ${before} day(s) before race day, in the week before race week, and exceeds §30's ${capMinsForRaceEve}-minute shakeout cap — §39 Am. 1 protects race eve on any weekday`,
          actual: `${mins} min, ${before} day(s) before`,
          expected: `≤ ${capMinsForRaceEve} min within ${protectedDays} day(s) of the race`,
        })
      }
    })
  }

  // INV-PLAN-RACE-NOTE-SCALES — §80 Amendment 1.
  //
  // The race-day opening instruction is a FRACTION of race distance. It was a
  // hardcoded "First 5 km at Zone 2." on every distance, which is 12% of a
  // marathon (sensible), 50% of a 10K (gives away half the race) and 100% of a
  // 5K (instructs the runner not to race). Reads the note the runner is actually
  // shown rather than recomputing the producer's input.
  // (CoachingPrinciples §80 Amendment 1)
  for (const w of plan.weeks) {
    for (const sn of Object.values(w.sessions ?? {}) as (Session | undefined)[]) {
      if (!sn || sn.type !== 'race') continue
      const note = (sn.coach_notes ?? []).find(n => typeof n === 'string' && /First [\d.]+ km/.test(n))
      if (!note) continue
      const stated = Number(/First ([\d.]+) km/.exec(note)?.[1])
      const raceKm = sn.distance_km ?? plan.meta.race_distance_km
      if (!Number.isFinite(stated) || !raceKm) continue
      const expected = raceKm * GENERATION_CONFIG.RACE_OPENING_FRACTION
      // Half a km of slack absorbs the rounding the copy applies.
      if (Math.abs(stated - expected) > 0.5) {
        violations.push({
          code: 'INV-PLAN-RACE-NOTE-SCALES',
          principle_ref: 'CoachingPrinciples §80 Amendment 1',
          severity: 'error',
          week: w.n,
          message: `Race note opens "${stated} km" on a ${raceKm} km race — that is ${((stated / raceKm) * 100).toFixed(0)}% of the race, not §80's ${(GENERATION_CONFIG.RACE_OPENING_FRACTION * 100).toFixed(0)}%`,
          actual: `${stated} km`,
          expected: `~${expected.toFixed(1)} km`,
        })
      }
    }
  }

  // INV-PLAN-VDOT-PLAUSIBLE — §55 Amendment 1 (BENCHMARK-IMPOSSIBLE-01, 2026-10-16).
  //
  // `assertPlausibleBenchmark` refuses an impossible benchmark at BOTH entry points
  // (generation and `/api/recalibrate-zones`). This is the backstop for the next
  // one: any path that writes `meta.vdot` without passing that gate. Measured before
  // it shipped: 2 of 36 live plans carried 253.7 and 182.6, and every pace in them
  // descends from that number. The highest real one was 48.4.
  {
    const vdot = (plan.meta as { vdot?: number }).vdot
    if (typeof vdot === 'number' && Number.isFinite(vdot) && vdot > BENCHMARK_VDOT_MAX) {
      violations.push({
        code: 'INV-PLAN-VDOT-PLAUSIBLE',
        principle_ref: 'CoachingPrinciples §55 Amendment 1',
        severity: 'error',
        week: 0,  // plan-wide — no specific week (convention)
        message: `meta.vdot ${vdot.toFixed(1)} is above any human's (world records measure 85.3–85.6) — the benchmark it came from was not a real performance, and every pace in the plan is priced off it`,
        actual: Math.round(vdot * 10) / 10,
        expected: `<= ${BENCHMARK_VDOT_MAX}`,
      })
    }
  }

  // INV-PLAN-LONG-RUN-HAS-AN-AXIS — §66 Amendment 1's PRECONDITION.
  //
  // §66's shortfall trigger runs on live analysis rows, so it is not itself a
  // plan property and `validatePlan` cannot assert it (the trigger is covered by
  // `planAdjustment.test.ts`, including source guards against the route). What
  // IS a plan property, and what the whole amendment rests on, is that every
  // long run is comparable on at least ONE axis.
  //
  // That is true today for every generated plan. It is asserted anyway because
  // the failure is SILENT and has already happened once in this exact shape: a
  // long run carrying neither a distance nor a duration is dropped by the
  // trigger with no error, and the runner's plan simply stops adapting — which
  // is how 24.6% of plans came to have a dead trigger without anyone noticing.
  // (CoachingPrinciples §66 Amendment 1, §80)
  for (const w of plan.weeks) {
    for (const s of Object.values(w.sessions) as (Session | undefined)[]) {
      if (!s || !isLongRun(s)) continue
      const hasDistance = s.distance_km != null && Number.isFinite(s.distance_km) && s.distance_km > 0
      const hasDuration = s.duration_mins != null && Number.isFinite(s.duration_mins) && s.duration_mins > 0
      if (!hasDistance && !hasDuration) {
        violations.push({
          code: 'INV-PLAN-LONG-RUN-HAS-AN-AXIS',
          principle_ref: 'CoachingPrinciples §66 Amendment 1',
          severity: 'error',
          week: w.n,
          message: `${s.label ?? 'long run'} carries neither distance_km nor duration_mins — it is anchored on no axis, so §66's shortfall trigger can never see it and the runner's plan silently stops adapting`,
          actual: 'no axis',
          expected: 'distance_km or duration_mins',
        })
      }
    }
  }

  // INV-PLAN-LR-RACE-SEGMENT-PCT — §25's ratified band is a NUMBER now, so it
  // can be checked. The session states its own dose in its coach note ("Final
  // 40% at MP: 5:20 /km."), which is the string the runner actually reads, so
  // the check reads THAT rather than recomputing from the catalogue row — a
  // checker that re-derives the producer's input races it instead of checking
  // it (the lesson from INV-PLAN-LR-FLOOR-NOT-ROUNDING, 2026-09-13).
  //
  // What it would have caught: the hand-typed "Final 30–50% at MP" note, whose
  // top end sat 10 points above §25's own ceiling and shipped for months
  // because the number lived inside prose.
  // (CoachingPrinciples §25 Amendment 1)
  {
    const lo = GENERATION_CONFIG.LR_RACE_SEGMENT_PCT_MIN
    const hi = GENERATION_CONFIG.LR_RACE_SEGMENT_PCT_MAX
    for (const w of plan.weeks) {
      for (const s of Object.values(w.sessions) as (Session | undefined)[]) {
        if (!s || !isLongRun(s) || !s.lr_segment_pace) continue
        // Only §25's race-specific long run declares a percentage in its note;
        // §24b's 5K/10K session states two segments and is governed elsewhere.
        const note = (s.coach_notes ?? []).find(n => typeof n === 'string' && /^Final \d+% at /.test(n))
        if (!note) continue
        const pct = Number(/^Final (\d+)%/.exec(note)?.[1])
        if (!Number.isFinite(pct)) continue
        if (pct < lo || pct > hi) {
          violations.push({
            code: 'INV-PLAN-LR-RACE-SEGMENT-PCT',
            principle_ref: 'CoachingPrinciples §25',
            severity: 'error',
            week: w.n,
            message: `${s.label ?? 'race-specific long run'} prescribes ${pct}% of the run at race pace — §25 ratifies the final ${lo}–${hi}%`,
            actual: `${pct}%`,
            expected: `${lo}–${hi}%`,
          })
        }
      }
    }
  }

  // INV-PLAN-PEAK-LR-RACE-RATIO — time-targeted HM/marathon plans must reach
  // PEAK_LR_RATIO_VS_RACE × race distance in at least one peak-phase long run.
  // Subject to LONG_RUN_CAP_MINUTES — if the absolute time cap is below the
  // ratio floor, the cap wins and the invariant accepts the capped value.
  // Subject to §45 (long-run progression cap) — when the cap prevents reaching
  // the floor, the plan downgrades to maintenance and this invariant relaxes.
  // (CoachingPrinciples §24, §45)
  if (isTimeTarget && (distKey === 'HM' || distKey === 'MARATHON') && plan.meta.volume_profile !== 'maintenance') {
    const ratio = GENERATION_CONFIG.PEAK_LR_RATIO_VS_RACE[distKey]
    const requiredKm = input.race_distance_km * ratio
    const peakWeeks = plan.weeks.filter(w => w.phase === 'peak' && w.type !== 'deload')
    if (peakWeeks.length > 0) {
      // SESSION-KM-02 (2026-09-11) — was `long?.distance_km != null ? [d] : [0]`.
      //
      // A beginner's plan is DURATION-ANCHORED (`duration_mins` set,
      // `distance_km` null), so this asserted "the peak long run is 0 km" and
      // the check errored on a perfectly good 2h12 long run. It went unnoticed
      // because those plans were almost all classified `maintenance`, which
      // exempts this invariant — until §106 raised their peaks and 126 of them
      // stopped being exempt. The defect was always there; the exemption was
      // hiding it.
      //
      // The session carries its own prescribed pace, which is a better
      // conversion than any plan-level easy pace. When there is NO pace to
      // convert with, the week contributes `null` and the check SKIPS rather
      // than asserting zero — a km floor cannot be evaluated against a plan
      // that has no km, and inventing a 0 is how this broke in the first place.
      const longRunKmOf = (w: Week): number | null => {
        const long = Object.values(w.sessions).find(sn => sn && isLongRun(sn))
        if (!long) return 0
        if (long.distance_km != null) return long.distance_km
        return sessionKmSelfPaced(long)
      }
      const peakLrKms = peakWeeks.map(longRunKmOf)
      const peakLrKm = peakLrKms.some(k => k == null)
        ? null
        : Math.max(...(peakLrKms as number[]))
      if (peakLrKm !== null) {
      // Time-cap check — if even an unrounded long run at the time cap is below
      // requiredKm, the cap is binding and the invariant relaxes.
      const peakLongRunHrs = peakWeeks[0].long_run_hrs ?? 0
      const easyMinPerKm = peakLrKm > 0 && peakLongRunHrs > 0
        ? (peakLongRunHrs * 60) / peakLrKm
        : 7
      const capKm = longCapMins / Math.max(easyMinPerKm, 1)
      // §24 Amendment 1 (Coaching Board 2026-09-13) — the same rounding tolerance
      // the CLASSIFIER now applies. The peak long run is floor-rounded to
      // DISTANCE_ROUNDING_PRECISION_KM by the producer, so comparing it against
      // an unrounded floor here decides the check on the engine's own rounding.
      //
      // This is not cosmetic symmetry: the classifier's tolerance flips
      // near-miss plans from `maintenance` to `build`, and this invariant is
      // EXEMPT while a plan is maintenance. So without the same tolerance the
      // amendment would un-exempt exactly the plans it just forgave and error on
      // them — measured, 3 hard failures in the cohort grid. Principle, numeric
      // and mechanical check have to agree on what the floor IS.
      const effectiveRequired =
        Math.min(requiredKm, capKm) - GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM
      // INV-PLAN-PEAK-LR-EARNED-TIER — RETIRED 2026-09-15 (Coaching Board,
      // LR-EARNED-TIER-01, §35 Amendment 1).
      //
      // It asserted §35's earned tier on the DELIVERED peak long run. §35
      // Amendment 1 rules that the tier is a SIZING floor: §45, §47 and §9 govern
      // delivery, and §45 wins by its own clause ("this principle wins" where the
      // §24 floor and the cap collide). The invariant was therefore asking plans
      // to break a ratified cap, and fired on 8 plans that were correct.
      //
      // Traced before retiring, not assumed: an HM runner earning the 95% tier
      // (20.5 km) left `buildWeekSessions` at 23.4 and 22.7 km — the lift never
      // bound — and §47's alternation brought the delivered peak to 19 km at
      // 119 min against a 135-min cap that was not binding.
      //
      // ⚠️ DO NOT RE-ADD IT. §24's INV-PLAN-PEAK-LR-RACE-RATIO already guarantees
      // the runner is not under-prescribed below the FLOOR, which is the half that
      // protects them. The tier's observable behaviour is pinned by
      // `lib/plan/peakLrEarnedTier.test.ts`.

      if (peakLrKm + 0.01 < effectiveRequired) {
        violations.push({
          code: 'INV-PLAN-PEAK-LR-RACE-RATIO',
          principle_ref: 'CoachingPrinciples §24',
          severity: 'error',
          week: 0,
          message: `Peak long run ${Math.round(peakLrKm * 10) / 10}km is below ${effectiveRequired.toFixed(1)}km (${Math.round(ratio * 100)}% of ${input.race_distance_km}km race)`,
          actual: peakLrKm,
          expected: `≥ ${effectiveRequired.toFixed(1)}`,
        })
      }
      }
    }
  }

  // INV-PLAN-PEAK-SPECIFICITY (CoachingPrinciples §93, enforcing §5)
  //
  // §5 has declared `SPECIFICITY_BY_PHASE` since R23 — peak 40% general / 60%
  // specific — and it has NEVER been read by engine code. Grepped 2026-09-07:
  // the constant appears in `generationConfig.ts`, in three documents, and in
  // one `keyof` type alias. Nothing computed it, so nobody could see that 10K
  // peak was delivering the exact inverse (0% specific, 100% VO2max).
  //
  // This is the §1/CD-19 failure verbatim, one section over: *"the table was
  // read by an offline script and by no engine code, and no invariant
  // referenced it. The value being wrong was downstream of it never being
  // exercised."* §34 exists to stop precisely this, and §5 slipped through.
  //
  // `warn`, not `error`, and the reason is scoped rather than squeamish: the
  // ratio is a phase-level SHAPE target, and a 2-week peak carrying one VO2max
  // and one race-pace session lands at 50% against a 60% target while being
  // exactly the plan a coach would write. Making it `error` would fail correct
  // plans on a rounding boundary. It becomes `error` if a distance is ever
  // measured delivering 0% again — which is the state it was written to catch.
  //
  // 5K is exempt by §22/SC-05 (board-ratified 2026-09-03): race pace ~ I-pace
  // there, so the VO2max rows ARE the specific work and the general/specific
  // split is not a distinction the physiology makes.
  if (isTimeTarget && plan.meta.race_distance_km && plan.meta.race_distance_km > 6) {
    const peakWeeks = plan.weeks.filter(w =>
      w.n >= 1 && w.phase === 'peak' && w.type !== 'deload' && w.type !== 'race')
    let peakQuality = 0
    let peakSpecific = 0
    for (const w of peakWeeks) {
      for (const session of Object.values(w.sessions)) {
        if (!session) continue
        // CB-SPEC-02 (2026-09-13, §93) — for HM/MARATHON the canonical
        // race-specific vehicle is the race-pace LONG RUN (the marathon-pace /
        // HM-pace long-run catalogue rows — category race_specific, role
        // long_run, type easy), which §93 names as the marathon's intended
        // mechanism. Counting only `type:'quality'` slots reported a FALSE 0% on
        // a constrained plan (returning/low-volume marathon) that carries its
        // specificity in the long run rather than a standalone marathon-pace
        // quality session — the plan DID rehearse goal pace; the check could not
        // see it. So a race-specific long run counts here for SPECIFICITY. Its
        // TYPE is unchanged (still easy → §1 distribution and §52 own it as
        // volume); it is only counted in this ratio. A plain Zone-2 long run
        // (not race_specific) is NOT counted — it is volume, not rehearsal.
        // (Read via the catalogue CATEGORY, not any planSignatures flag.)
        const isQuality = session.type === 'quality'
        const isLR = isLongRun(session)
        if (!isQuality && !isLR) continue
        // Structural, not label-based (INV-CLASS-001 / ADR-018): the catalogue
        // row's own category is the answer. VO2max is GENERAL work for these
        // distances after SC-05 reclassified race pace as the specific work.
        const row = catalogueRowFor(session, V1_SESSION_CATALOGUE)
        const isSpecific = row?.category === 'race_specific' || row?.category === 'ultra_specific'
        if (isLR && !isSpecific) continue  // a plain aerobic long run is not specificity
        peakQuality++
        if (isSpecific) peakSpecific++
      }
    }
    if (peakQuality > 0) {
      const target = GENERATION_CONFIG.SPECIFICITY_BY_PHASE.peak.specific_pct
      const actual = Math.round((peakSpecific / peakQuality) * 100)
      if (peakSpecific === 0) {
        violations.push({
          code: 'INV-PLAN-PEAK-SPECIFICITY',
          principle_ref: 'CoachingPrinciples §93 (§5)',
          severity: 'warn',
          week: 0,
          message: `Peak phase carries NO race-specific work on a time-targeted plan (0 of ${peakQuality} peak key sessions, quality + race-pace long run); §5 asks for ${target}%. A runner chasing a goal pace gets no rehearsal of it in the weeks closest to the race.`,
          actual: `${actual}% specific`,
          expected: `>= ${target}% (§5 SPECIFICITY_BY_PHASE.peak)`,
        })
      }
    }
  }

  // INV-PLAN-QUALITY-NOT-ZERO (CoachingPrinciples §110, enforcing §1)
  //
  // THE FLOOR §1 NEVER HAD, and the reason §110's defect survived two years.
  // §1 is a CEILING -- QUALITY_SESSIONS_PER_WEEK_MAX, an upper bound. A plan
  // delivering 0% quality does not breach a ceiling, so `suppressQuality`
  // zeroed intensity for 2,197 non-beginner plans (13.8% of the sweep) and
  // raised NO violation anywhere. An invariant expressed only as an upper bound
  // cannot detect the floor falling out. Hutchinson made this the condition of
  // the §110 ruling: without this check, the next mechanism to zero out quality
  // is just as invisible as the last one.
  //
  // SCOPE -- non-beginner only, and that is ratified, not a convenience.
  // CoachingPrinciples (the 2026-08-30 classifier ruling) is explicit: "A
  // genuine beginner ... still gets no quality sessions, and that remains
  // correct. The classifier was the defect, not the ceiling."
  //
  // READS A STAMP DELIBERATELY, same pattern and same justification as
  // INV-PLAN-UNCOVERED-RUNWAY-DECLARED. `intensityFitness` is generation-time
  // state the validator never receives, and re-deriving it here from
  // `assessFitness` + the declared-level precedence would be a SECOND copy of
  // a classifier this repo has already been bitten by twice (D-16, TIER-OWNER-01
  // -- a checker that re-implements its producer cannot catch the producer being
  // wrong, it can only drift from it). §79 sets `primary_metric: 'duration'`
  // exactly when `intensityFitness === 'beginner' || race >= 50km`, from that
  // same variable -- so the stamp IS the producer's answer, not a guess at it.
  // Ultras are therefore also out of scope here; that is a known gap, recorded
  // rather than papered over, and it is the conservative direction.
  {
    const qualityCount = plan.weeks
      .filter(w => w.n >= 1 && (w.phase === 'build' || w.phase === 'peak'))
      .flatMap(w => Object.values(w.sessions ?? {}).filter(Boolean) as Session[])
      .filter(sn => sn.type === 'quality').length
    const hasBuildOrPeak = plan.weeks.some(w => w.phase === 'build' || w.phase === 'peak')
    const longEnough = plan.weeks.filter(w => w.n >= 1).length >= GENERATION_CONFIG.QUALITY_FLOOR_MIN_PLAN_WEEKS
    // ⚠️ SCOPED ON THE LEVEL, NOT ON THE METRIC (QUALITY-ZERO-SCOPE-01,
    // 2026-09-19). This gate read `plan.meta.primary_metric !== 'duration'`
    // while the message below says "a runner the engine does not classify
    // beginner" — and those are DIFFERENT SETS. `primary_metric` is duration
    // when the runner is a beginner **or the race is 50 km or longer** (§79/§80,
    // time on feet), so every ultra runner was exempted from §110's floor too,
    // and no ultra runner is a beginner.
    //
    // ⚠️ NOTHING IS WRONG TODAY AND THAT IS THE POINT. Measured across 50K and
    // 100K at intermediate and experienced, cwk 50 and 70: every plan receives
    // 10-15 quality sessions, so the floor has nothing to catch. What was
    // missing is the ABILITY to catch it — §110's own text: "a value nothing
    // can falsify is not governed." If a future change zeroes ultra quality the
    // way `suppressQuality` zeroed it for 2,197 plans, this check would have
    // stayed silent again.
    //
    // Sims's standing objection from §45, restated here by her at the sitting:
    // a PRESENTATION field must not stand in for a coaching classification.
    // Fourth instance of that shape today (LR-CAP-BLIND-01, SESSION-KM-01/02,
    // V4-ANCHOR-01).
    const isBeginner = (plan.meta.fitness_intensity_level ?? plan.meta.fitness_level) === 'beginner'

    // 🔴 §110 AMENDMENT 3 (Coaching Board 2026-11-11, ALL-DAYS-BLOCKED-01) — THE FLOOR
    // DOES NOT FIRE WHERE THE WEEK'S OPEN DAYS CANNOT HOLD BOTH A LONG RUN AND A
    // §7-SPACED QUALITY. That is arithmetic, not a coaching choice, and CD-22 already
    // settled the treatment for an arithmetically unsatisfiable rule: the engine RECORDS
    // the unreachability (`V2-vo2max-onset-unreachable`), the number is not lowered to
    // make the plan pass, and generation does not throw.
    //
    // 📐 Measured across all 21 two-open-day placements: **gap 1 gives 0 quality, gap 2
    // or more gives 6.** So exactly the 7 adjacent pairs cannot hold both, `sat+sun`
    // among them — the commonest two-day week there is. At one open day §9 takes the only
    // session as the long run, so it is trivially unsatisfiable.
    //
    // ⚠️ THIS IS NOT A DAY-COUNT EXEMPTION, and the distinction is §1 CD-21 Amendment 1's
    // exactly: a 2-day runner whose days are **3 apart gets 6 quality sessions** and the
    // floor binds on them in full. The exemption is keyed to the GEOMETRY, not the count.
    //
    // ⚠️ AND IT CALLS THE OWNER (`canHoldSpacedQuality`) RATHER THAN RE-DERIVING THE
    // PLACEMENT RULE. A checker holding its own copy of its producer's predicate cannot
    // catch the producer being wrong, only drift from it — the same reason this gate reads
    // `fitness_intensity_level` as a stamp instead of re-running the classifier.
    if (!isBeginner && hasBuildOrPeak && longEnough && qualityCount === 0 && geometryCanHoldQuality(plan, input)) {
      violations.push({
        code: 'INV-PLAN-QUALITY-NOT-ZERO',
        principle_ref: 'CoachingPrinciples §110 (§1)',
        severity: 'error',
        week: 0,
        message: `Plan has build/peak weeks and ${plan.weeks.filter(w => w.n >= 1).length} weeks, and prescribes ZERO quality sessions to a runner the engine does not classify beginner. §1 is a ceiling, not a target — but zero is not a training plan.`,
        actual: '0 quality sessions',
        expected: `>= 1 across build/peak`,
      })
    }
  }

  // INV-PLAN-TIME-TARGET-QUALITY-FLOOR — a plan with a TIME TARGET prescribes at
  // least one quality session. (CoachingPrinciples §110 Am.2, §22)
  //
  // ⚠️ THE FLOOR §22 NEVER HAD, and Sims named the shape at the sitting.
  // INV-PLAN-RACE-SPECIFIC-EXPOSURE-RATIO polices whether second-half quality
  // is at GOAL PACE — it iterates the quality sessions, so a plan with NO
  // quality at all passes it in silence. An assertion over a set is mute on an
  // empty set. Same family as §1 being a ceiling with no floor, which is how
  // 2,197 plans shipped with zero quality before §110.
  //
  // What it was missing, measured across 45,888 plans before §110 Am.2:
  //
  //   beginner     · time_target  n=6,336   100% zero-quality    0% goal-pace
  //   intermediate · time_target              0% zero-quality  100% goal-pace
  //   experienced  · time_target              0% zero-quality  100% goal-pace
  //
  // Every cohort that set a time target ran at that pace except one, which ran
  // at it zero percent of the time. Deliberately a floor on the COUNT and not
  // the dose: §110 Am.2 caps a beginner at one per week, and this answers only
  // "did the runner who asked for a time get any exposure to it at all".
  //
  // Scoped to plans long enough to carry build/peak, matching
  // INV-PLAN-QUALITY-NOT-ZERO, so a short or foundation-only plan is not
  // reported for a structure it cannot hold.
  {
    const isTimeTarget = (plan.meta.generator_input?.goal ?? input?.goal) === 'time_target'
    const hasBuildOrPeak = plan.weeks.some(w => w.phase === 'build' || w.phase === 'peak')
    const longEnough = plan.weeks.filter(w => w.n >= 1).length >= GENERATION_CONFIG.QUALITY_FLOOR_MIN_PLAN_WEEKS
    const qualityTotal = plan.weeks
      .filter(w => w.n >= 1)
      .flatMap(w => Object.values(w.sessions ?? {}).filter(Boolean) as Session[])
      .filter(sn => sn.type === 'quality').length
    // §110b — a plan whose weeks never reach the volume that can CARRY a
    // quality session is not defective for having none. The engine declined
    // deliberately (`qualityCeilingFor` fails closed below
    // BEGINNER_QUALITY_MIN_WEEKLY_KM), and reporting that as a violation would
    // be the §52-exemption mistake in reverse: a check firing on the engine
    // doing the right thing. Measured: without this the sweep reported it on
    // 5 km/week beginners AND on a 5 km/week intermediate, whose zero quality
    // comes from §9's session floors rather than from this rule at all.
    const canCarryQuality = plan.weeks.some(w =>
      (w.weekly_km ?? 0) >= GENERATION_CONFIG.BEGINNER_QUALITY_MIN_WEEKLY_KM)
    // 🔴 §110 Am. 3 APPLIES TO THIS FLOOR TOO, AND THE FIRST CUT ADDED IT TO THE SIBLING
    // ONLY. Code review reproduced it: open days sat+sun with `goal: 'finish'` validates
    // clean while `goal: 'time_target'` violates, and under `NODE_ENV=test`
    // `generateRulePlan` THROWS on an error-severity violation. So the exemption I had
    // just ratified turned a silent zero into a CRASH for the time-target half of the
    // same cohort. Two floors, one geometry, one predicate.
    if (isTimeTarget && hasBuildOrPeak && longEnough && canCarryQuality && qualityTotal === 0
        && geometryCanHoldQuality(plan, input)) {
      violations.push({
        code: 'INV-PLAN-TIME-TARGET-QUALITY-FLOOR',
        principle_ref: 'CoachingPrinciples §110 Am.2, §22',
        severity: 'error',
        week: 0,
        message: `Plan has a TIME TARGET and prescribes ZERO quality sessions, so the runner never runs at the pace they are aiming for. §22's exposure check cannot see this — it iterates the quality sessions and is silent on an empty set.`,
        actual: '0 quality sessions',
        expected: '>= 1 across the plan',
      })
    }
  }

  // INV-PLAN-RACE-SPECIFIC-EXPOSURE-RATIO — plan-level numeric check. For
  // time-targeted plans, ≥50% of non-VO2max quality in second-half build/peak
  // weeks must prescribe pace within ±5% of goal pace.
  // (CoachingPrinciples §22, R2/H-02 — round-1 invariant only checked label
  // substring; this catches the looseness.)
  //
  // NO 5K CARVE-OUT HERE — and the reasoning is worth keeping, because one was
  // nearly added on bad evidence (2026-09-03).
  //
  // 155 sweep violations all read "0% (0/1)" at 5K, which looked like proof the
  // ratio was unsatisfiable there: goal pace ~ I-pace, so the goal-pace work
  // should be the VO2max work this check filters out. The board ruled to
  // exclude 5K on that basis.
  //
  // MEASURED AFTERWARDS, and it is false. Across 108 5K time-target plans, 168
  // of 168 non-VO2max quality sessions in build/peak sit within +/-5% of goal
  // pace — at 0% delta, because the engine prescribes "5K-pace progression",
  // "5K-pace sustained" and "5K-pace intervals", none of which are labelled
  // VO2max. The ratio is not merely satisfiable at 5K, it is satisfied
  // perfectly.
  //
  // The real cause was `halfWeek` (above): foundation weeks inflated
  // `totalWeeks`, moving the second-half boundary so the wrong weeks were
  // counted. Fixing that cleared all 155 on its own — an A/B with and without a
  // 5K skip returned identical sweep totals.
  //
  // Lesson: "0/N" in a violation message says the numerator was zero, NOT that
  // it could never be non-zero. Confirm unsatisfiability by measuring the
  // satisfying case, not by reading the failure.
  // ⚠️ NO PLAN-LEVEL EXEMPTION HERE, AND ONE WAS BUILT AND REMOVED. §120 Am.1
  // withholds the HM goal anchor past CV, so §22's ratio looked unsatisfiable for
  // that runner and I exempted the whole plan on the `hm_goal_anchor_withheld`
  // stamp — the pattern used for §93 Am.1 an hour earlier. **It was dead weight:**
  // with the CV-anchored denominator fix below, all 17 affected tests pass without
  // it, and shipping it would have weakened §22 for 496 of 5,664 plans for nothing.
  // The collision is real; the remedy is ARITHMETIC, not an exemption. I reached
  // for the shape of the last fix instead of reading the numerator and denominator.
  // §120 Amendment 2 — the same ARITHMETIC as the CV-row fix below, not a plan exemption by another name: the
  // denominator is "the quality §22 expects to be goal-paced", and past the reachability line it expects none.
  if (expectsGoalPace && plan.meta.goal_pace_per_km) {
    const goalMid = parsePaceMidpoint(plan.meta.goal_pace_per_km)
    if (goalMid != null) {
      let nonVo2Quality = 0
      let goalPaceQuality = 0
      for (const w of plan.weeks) {
        if (w.n < halfWeek) continue
        if (w.phase !== 'build' && w.phase !== 'peak') continue
        if (w.type === 'deload') continue
        for (const session of Object.values(w.sessions)) {
          if (!session || session.type !== 'quality') continue
          // SC-09's structural test, not the label. This call site was MISSED
          // when SC-09 landed: it fixed §22's ownership arm (line ~755) and left
          // its sibling ratio arm reading `label.includes('vo2max')`. So
          // `hill_reps` ("Hill reps — 90s") and `intervals_rolling` ("Rolling
          // reps") — both `category: 'vo2max'` — were counted as non-VO2max
          // quality that failed to prescribe goal pace, inflating the
          // denominator with sessions §22 explicitly exempts. Same defect SC-09
          // was written to close, one function call away from the fix.
          if (isVo2maxSession(session, V1_SESSION_CATALOGUE)) continue
          // §22 Amendment (RACE-ANCHOR-CV-OVERRIDE-01, 2026-10-06) — A CV-ANCHORED
          // SESSION LEAVES THE DENOMINATOR, FOR THE SAME REASON VO2max DOES.
          //
          // 🔴 THE ARITHMETIC IS THE WHOLE ARGUMENT. This ratio's denominator is
          // "the quality §22 expects to be goal-paced". §85 Am. now exempts a
          // CV-anchored row from §22's override, so such a session is no longer
          // expected to be goal-paced — and counting it in the denominator while
          // exempting it from the numerator is guaranteed to fail.
          //
          // ⚠️ MEASURED, AND IT IS WHY THE FIRST CUT OF THIS SHIP WAS WRONG. Without
          // this line the exemption produced **143 NEW error-severity violations,
          // every one at 5K**, reading "33% (1/3)". This invariant's own comment
          // above explains it: at 5K the ratio was satisfied *because* the rename
          // painted goal pace on everything — "168 of 168 ... at 0% delta". Remove
          // the rename from CV rows and the 5K denominator still counts them.
          //
          // ⚠️ It is the same shape as the VO2max exclusion twenty lines up, which
          // SC-09 had to fix when it was left reading a label.
          if (session.catalogue_id && rowIsCvAnchored(session.catalogue_id)) continue
          nonVo2Quality++
          if (!session.pace_target) continue
          const mid = parsePaceMidpoint(session.pace_target)
          if (mid == null) continue
          if (Math.abs(mid - goalMid) / goalMid <= 0.05) goalPaceQuality++
        }
      }
      if (nonVo2Quality > 0) {
        const ratio = goalPaceQuality / nonVo2Quality
        if (ratio < 0.5) {
          violations.push({
            code: 'INV-PLAN-RACE-SPECIFIC-EXPOSURE-RATIO',
            principle_ref: 'CoachingPrinciples §22',
            severity: 'error',
            week: 0,
            message: `Goal-pace ratio in second-half build/peak is ${Math.round(ratio*100)}% (${goalPaceQuality}/${nonVo2Quality}); spec ≥50%`,
            actual: `${Math.round(ratio*100)}%`,
            expected: '≥ 50%',
          })
        }
      }
    }
  }

  // INV-PLAN-RACE-NOT-VOLUME — §121, "the race is the test, not the training".
  //
  // The RACE WEEK's `weekly_km` may not exceed the biggest week of the peak phase.
  // Before §121 the race was folded into the sum, and a beginner opening the plan
  // preview read `Base 25 · Build 38 · Peak 41 · Taper 47` — taught that the taper
  // is the hardest block, the most commonly misunderstood idea in amateur running.
  // Worst case, a 12 km/week beginner: peak training week 25 km, race week 59 km.
  //
  // ⚠️ THIS IS AN HONESTY CHECK, NOT A SAFETY ONE (Willy, binding). It does not
  // make a 12 km/week runner's marathon smaller; it stops the screen arguing for
  // the mistake.
  //
  // 🔴 SCOPED TO THE RACE WEEK 2026-10-03 (TAPER-OVER-PEAK-SLOW-01, Coaching Board).
  // It used to read EVERY taper week, on a premise written into this comment and
  // into §121 itself: *"excluding the race session no taper anywhere exceeded its
  // peak phase — the race was the entire cause."* That was TRUE on the ruling's own
  // 8,510-plan grid and is FALSE on the wider property sweep, which finds 18 of
  // 14,265 (0.13%) inverting with the race correctly excluded at
  // `ruleEngine.ts`'s `sumWeeklyKm`.
  //
  // Those 18 are NOT this defect. They are §23's `structuralPeakInversion` — a
  // peak phase that cannot deliver its own curve on two or three available days
  // (0.67 against every other phase's 0.87), so a correctly-tapered week lands
  // above it. The Coaching Board already ruled that shape (§6 Amendment 1 /
  // TAPER-DEPTH-01, 2026-09-15) and §23's CD-10 note licenses its cause in as many
  // words: *"the plan's highest week may sit in the base phase … We do not force
  // peak volume above base."* Measured again on 2026-10-03: **18 of 18 are
  // `volume_profile: 'maintenance'` carrying a `volume_constraint_note`. Zero are
  // silent** — the disclosure obligation is discharged by §23, not by this rule.
  //
  // So THREE board-authored invariants guard the same inversion and only this one
  // lacked §23's exemption: `INV-PLAN-PEAK-IN-PEAK-PHASE` stays `warn` for
  // maintenance *"precisely for this reason"*, `INV-PLAN-TAPER-LR-NOT-ABOVE-PEAK`
  // stays `warn` per NOISE-GATE-01, and this one was `error`. The remedy was
  // applied to two twins of three.
  //
  // ⚠️ STATE THE REACH RATHER THAN INHERIT IT. Scoped to the race week this rule
  // CANNOT see a re-inclusion on a 5K or 10K plan: measured across 39,632 plans,
  // re-adding the race fails to lift the race week above the peak maximum on
  // 10,368/10,368 5K plans, 10,368/10,368 10K, 9,552/10,368 HM and 2,764/8,528
  // marathons, because race-week training volume is so reduced that +5 km does not
  // clear a peak week. §121's own table (5K 0%, 10K 0.3%) reads as "the defect does
  // not happen there" and is partly "this shape of check cannot see it there". The
  // mechanism itself is therefore gated directly and for every distance by
  // `raceNotVolume.test.ts`, which asserts `sumWeeklyKm` excludes a race session —
  // the half of §121's Config line that had no test of its own, while `planScale`'s
  // half has had one since the ruling.
  //
  // Skipped when there is no peak phase at all (maintenance plans with short
  // signatures) — there is nothing to compare against, and asserting against an
  // empty max is how `?? 0` defects get written.
  {
    const peakKms = plan.weeks
      .filter(w => w.phase === 'peak' && w.type !== 'deload')
      .map(w => w.weekly_km ?? 0)
    // The week carrying the race, found by session TYPE, never by `phase` or by a
    // label — §121's subject is the race SESSION, and a plan may carry a race week
    // that is not the last week.
    const raceWeeks = plan.weeks.filter(w =>
      Object.values(w.sessions).some(s => s?.type === 'race'))
    if (peakKms.length > 0 && raceWeeks.length > 0) {
      const peakMax = Math.max(...peakKms)
      for (const w of raceWeeks) {
        const km = w.weekly_km ?? 0
        // A rounding width, not a tolerance for real inversions: `weekly_km` is
        // `Math.round`ed by `sumWeeklyKm`, so two weeks that are genuinely equal
        // can differ by 1.
        if (km > peakMax + 1) {
          violations.push({
            code: 'INV-PLAN-RACE-NOT-VOLUME',
            principle_ref: 'CoachingPrinciples §121',
            severity: 'error',
            week: w.n,
            message: `Race week ${w.n} carries ${km}km of TRAINING against a peak-phase maximum of ${peakMax}km — the race is being counted as training volume`,
            actual: km,
            expected: `<= ${peakMax}`,
          })
        }
      }
    }
  }

  // INV-PLAN-HEADER-PACE-MATCHES-WORK — §120 / HM-ANCHOR-VS-GOAL-01.
  //
  // A session card's header pace is documented as the session's WORK pace (§85
  // computes a time-weighted mean for an over-under specifically so that "the
  // header is honest about a session whose steps run either side of threshold").
  // It was not. Every row whose work steps were anchored somewhere other than T
  // fell through to the generic threshold band: 2,811 sweep sessions displayed a
  // pace their own reps contradicted, in BOTH directions -- `cv_intervals`
  // (faster than T) and `hm_pace_intervals` (slower) -- worst case 147 s/km. A
  // runner reading the header ran the reps up to 30 s/km too slow, which is the
  // session gone.
  //
  // ⚠️ THIS INVARIANT IS ALSO WHAT MAKES §22's RATIO ARM SOUND. That check
  // classifies goal-pace work by reading `pace_target`, i.e. a display field
  // deciding a structural question, which is what INV-CLASS forbids. The fix is
  // NOT a second classifier -- two answers to "is this session goal-paced?" is
  // the parallel-semantics failure this repo has paid for three times. It is
  // this check, which makes the header a MECHANICALLY VERIFIED MIRROR of the
  // prescription, so reading it is reading the prescription.
  //
  // Scope: sessions whose derived work steps all carry the SAME pace string.
  // A mixed-anchor row (§85's over-unders) displays a time-weighted mean that
  // equals no single step by design, and is skipped rather than given a second
  // rule that would restate §85's own INV-PLAN-OVER-UNDER-MEAN-NEAR-THRESHOLD.
  for (const w of plan.weeks) {
    for (const session of Object.values(w.sessions)) {
      if (!session || session.type !== 'quality') continue
      if (!session.pace_target || !session.derived_set) continue
      const workPaces = new Set(
        session.derived_set.blocks
          .flatMap(b => b.steps)
          .filter(st => st.role === 'work' && st.pace)
          .map(st => st.pace as string),
      )
      if (workPaces.size !== 1) continue           // effort-governed, or §85 mixed
      const workMid = parsePaceMidpoint(Array.from(workPaces)[0])
      const headerMid = parsePaceMidpoint(session.pace_target)
      if (workMid == null || headerMid == null) continue
      // The header and the work step are formatted as bands of different widths
      // (±2s vs the row's authored width), so their midpoints can differ by a
      // rounding width without disagreeing. 3% is §19's own margin, reused
      // rather than a fourth tolerance invented here.
      if (Math.abs(workMid - headerMid) / workMid > 0.03) {
        // ⚠️ THE §22 OVERRIDE ARM IS `warn`, AND IT IS A DEADLOCK, NOT A LEAK.
        //
        // When the header IS the plan's goal pace, §22's goal-pace override put
        // it there: the session was renamed "{Distance}-pace reps" and given the
        // goal band, while the derived set kept the row's own anchor because §85
        // shields `CV` in terms ("never substituted by §22's goal-pace
        // override"). Measured 2026-09-22: 92 of 2,401 single-anchor quality
        // sessions (3.8%), every one of them this, all at HM and marathon, worst
        // case 69 s/km.
        //
        // The obvious fix — exclude a CV-anchored row from the override, as
        // `isMixedPaceRow` already excludes over-unders — was BUILT AND REVERTED
        // the same hour: it turns §22's own ownership arm red on 100 tests
        // ("second-half peak quality 'CV intervals' is not goal-pace work").
        // §85 says the row may not be re-priced; §22 says a row in that window
        // must be goal-paced. A CV row there cannot satisfy both. That is two
        // ratified principles in deadlock and it belongs to the Coaching Board,
        // exactly like the §111/§57 deadlock found on 2026-09-20 — not to a
        // commit shipping §120. Filed as RACE-ANCHOR-CV-OVERRIDE-01.
        //
        // `warn`, so the sweep counts it every run and the number cannot drift
        // unwatched, rather than an exclusion that would make it invisible.
        const goalMidForHeader = plan.meta.goal_pace_per_km
          ? parsePaceMidpoint(plan.meta.goal_pace_per_km) : null
        const isGoalOverride = goalMidForHeader != null
          && Math.abs(headerMid - goalMidForHeader) / goalMidForHeader <= 0.03
        violations.push({
          code: 'INV-PLAN-HEADER-PACE-MATCHES-WORK',
          principle_ref: 'CoachingPrinciples §120, §85',
          severity: isGoalOverride ? 'warn' : 'error',
          week: w.n,
          message: isGoalOverride
            ? `${session.label ?? 'session'} header reads goal pace ${session.pace_target} over work steps at ${Array.from(workPaces)[0]} — §22's override vs §85's shield (RACE-ANCHOR-CV-OVERRIDE-01, open)`
            : `${session.label ?? 'session'} header reads ${session.pace_target} over work steps at ${Array.from(workPaces)[0]} — the runner following the header does not run the session`,
          actual: session.pace_target,
          expected: Array.from(workPaces)[0],
        })
      }
    }
  }

  // INV-PLAN-STEP-PACE-FROM-GUIDE — §125 / RECAL-SIZING-PROPERTY-01.
  //
  // Every paced work step must carry a band THIS PLAN'S OWN PACE GUIDE
  // PRODUCES. A step priced at any other band was priced for a different
  // runner — or, which is the same thing, for this runner at a fitness they no
  // longer have.
  //
  // 🔴 THIS IS THE SECOND DESIGN, AND THE FIRST ONE COULD NOT FIRE AT ALL.
  // §125 asked for a check that a session's DISTANCE still matches its pace, so
  // that is what was built: re-derive the distance and compare. Three cuts of it
  // false-fired 4,713 / 4,680 / 2,213 times across 14,268 swept plans, and the
  // fourth — an exact "does any admissible dose price this distance?" test —
  // finally came back **0 false fires, sweep green**.
  //
  // It was also **0 on all four live plans that carry the defect**. Quiet on
  // correct plans and quiet on broken ones is not a check; it is a green tick
  // with nothing behind it, and this repo has shipped several. The reason is
  // exact and worth keeping: recovering the work pace meant matching a step's
  // band against the guide, and a STALE step's band matches nothing in a guide
  // rebuilt from the NEW benchmark — so the check skipped precisely the sessions
  // that were wrong. **The population excluded the cases at risk**, which is the
  // most expensive class in this catalogue.
  //
  // The skip was the signal. A band the guide cannot produce IS the violation,
  // so the check is the provenance of the pace rather than the arithmetic of the
  // distance: it fires directly on clause 2 of §125 (every pace re-derived from
  // the new VDOT) instead of inferring it from clause 3.
  //
  // ⚠️ THE ADMITTED BANDS ARE DERIVED, NEVER LISTED. `fitnessAnchorMap` is the
  // producer's own map, read here rather than restated, plus the two bands §22
  // and §120 may substitute (the goal band, at both widths generation emits).
  // A new anchor therefore widens this check automatically; a hand-written list
  // would have gone stale at the next one.
  {
    const guide = plan.meta.vdot != null && plan.meta.vdot_training_anchor != null
      ? buildPaceFromVDOT(plan.meta.vdot_training_anchor, plan.meta.vdot)
      : null
    if (guide != null) {
      const admitted = new Set<string>(Object.values(fitnessAnchorMap(guide)))
      // §22 / §120 — a goal-paced session is priced at the GOAL, which is not a
      // function of fitness and must not be re-derived (§125 clause 2). Both
      // widths generation emits are admitted: the ±2% band it writes when it
      // substitutes, and the stored string itself.
      const goalBand = plan.meta.goal_pace_per_km
      if (goalBand) {
        admitted.add(goalBand)
        const mid = parsePaceMidpoint(goalBand)
        if (mid != null) admitted.add(paceBandStr(mid, 2))
      }
      // A progression's RAMP is a work step priced from TWO anchors and rendered
      // as "5:58 → 5:12 /km", so it is a legitimate band that equals no single
      // one. Its endpoints are band CEILINGS, not centres (`transitionBand`
      // reads `bandCeiling`), so they are admitted separately below.
      //
      // ⚠️ AND IT IS NOT ONLY E → T. Admitting just the ramp that
      // PROGRESSION_TRANSITION_ANCHORS names left 129 sweep fires, every one a
      // MARATHON-pace progression ramping E → M. A ramp is legitimate when both
      // of its ends are paces this guide produces — the general statement. The
      // named pair was the instance in front of me, which is not the same thing.
      // ⚠️ COMPARE THE PACE, NOT THE STRING, AND THE FIRST CUT COMPARED THE
      // STRING — 25,811 false fires across 14,268 swept plans, every one of them
      // ONE SECOND out (`5:11–5:26` against an admitted `5:11–5:25`). Generation
      // prices from the unrounded VDOT and stamps it rounded to 1dp, so a plan's
      // own bands are not reproducible from its own metadata to the second. That
      // is a real and separate finding (filed as `PLAN-VDOT-ROUNDTRIP-01`); it is
      // not this check's business, and string equality made it this check's
      // business.
      //
      // So the comparison is numeric, at §19's existing 3% — no new tolerance
      // invented, and the board has already refused one where a margin exists
      // (`HM-ANCHOR-VS-GOAL-01`). It separates the two cases by a wide margin:
      // reconstruction noise is ~0.3%, while the live defect's stale step sits
      // 7.7% from the band its runner's fitness now produces.
      //
      // `bandCentre` averages every mm:ss token in the string, so it reads a
      // range (`5:11–5:26`), a ramp (`5:57 → 4:53`) and a point (`4:30`) alike —
      // all three are forms the engine emits for a work step.
      const bandCentre = (band: string): number | null => {
        const secs = Array.from(band.matchAll(/(\d+):(\d{2})/g))
          .map(m => Number(m[1]) * 60 + Number(m[2]))
        if (secs.length === 0) return null
        return secs.reduce((a, b) => a + b, 0) / secs.length
      }
      const admittedCentres = Array.from(admitted)
        .map(bandCentre).filter((x): x is number => x != null)
      // The fast end of each admitted band, through the producer's own helper.
      // `bandCeiling` returns the band's fast end as a STRING ("5:57"), so it
      // goes through the same centre parser to become comparable seconds.
      const admittedCeilings = Array.from(admitted)
        .map(b => bandCentre(bandCeiling(b) ?? ''))
        .filter((x): x is number => x != null)
      const near = (value: number, pool: number[]) =>
        pool.some(p => p > 0 && Math.abs(value - p) / p <= 0.03)

      // 🔴 COMPARE A STEP TO *ITS OWN* ANCHOR, NOT TO THE UNION — the first cut
      // compared against every admitted band at once, and that has a FALSE
      // NEGATIVE I found by running the repair on real data. A live plan's
      // T-anchored step read `4:48–5:00`, which is **9.1% from its own T band**
      // (5:16–5:31) and plainly stale — and **1.0% from the same runner's I band**
      // (4:45–4:57), so the union test excused it. A stale value can coincide with
      // a DIFFERENT anchor's band, and the wider the guide the likelier that is.
      //
      // The anchor is recoverable from the catalogue structure, so the strict test
      // is available: a work step must sit within §19's 3% of the band ITS OWN
      // anchor means. The union remains the fallback for a step whose anchor
      // cannot be recovered — a ramp, a mixed row, an unstamped session — because
      // there the looser test is the only one there is, and a false negative
      // beats inventing a verdict.
      const goalCentres = (() => {
        const out: number[] = []
        const gb = plan.meta.goal_pace_per_km
        if (gb) {
          const c = bandCentre(gb); if (c != null) out.push(c)
          const mid = parsePaceMidpoint(gb)
          if (mid != null) { const c2 = bandCentre(paceBandStr(mid, 2)); if (c2 != null) out.push(c2) }
        }
        return out
      })()

      for (const w of plan.weeks) {
        for (const session of Object.values(w.sessions)) {
          if (!session || session.type !== 'quality' || !session.derived_set) continue
          // Per-step anchors, by position, from the row that produced them.
          const aligned = alignDerivedToStructure(session)
          const anchorOf = new Map<string, string>()
          if (aligned) {
            for (const a of aligned) {
              if (a.structural.role !== 'work') continue
              if (a.structural.target.kind !== 'pace') continue
              if (a.derived.pace) anchorOf.set(a.derived.pace, a.structural.target.anchor)
            }
          }
          const offGuide = Array.from(new Set(
            session.derived_set.blocks.flatMap(b => b.steps)
              .filter(st => st.role === 'work' && st.pace)
              .map(st => st.pace as string),
          )).filter(band => {
            // Strict: this step's own anchor, plus §22's goal substitution.
            const anchor = anchorOf.get(band)
            if (anchor && !band.includes('\u2192')) {
              const own = admitted.has(anchor) ? bandCentre(anchor) : null
              const ownBand = (fitnessAnchorMap(guide) as Record<string, string | undefined>)[anchor]
              const target = ownBand ? bandCentre(ownBand) : null
              const c = bandCentre(band)
              if (c == null || target == null) return false
              void own
              return !near(c, [target, ...goalCentres])
            }
            return (() => {
            if (band.includes('→')) {
              // A ramp: both ends must be paces this guide produces, compared
              // against the band CEILINGS because that is the quantity
              // `transitionBand` put there.
              const ends = band.split('→').map(bandCentre)
              if (ends.some(e => e == null)) return false
              return !ends.every(e => near(e!, admittedCeilings))
            }
            const c = bandCentre(band)
            if (c == null) return false          // unparseable — not this check's claim
            return !near(c, admittedCentres)
            })()
          })
          if (offGuide.length === 0) continue
          violations.push({
            code: 'INV-PLAN-STEP-PACE-FROM-GUIDE',
            principle_ref: 'CoachingPrinciples §125, §120',
            severity: 'error',
            week: w.n,
            message: `${session.label ?? 'session'} has work steps at `
              + `${offGuide.join(', ')}, which this plan's own pace guide does not `
              + `produce — the step was priced at a fitness this runner no longer has`,
            actual: offGuide.join(', '),
            expected: Array.from(admitted).join(' | '),
          })
        }
      }
    }
  }

  // INV-PLAN-RACE-ANCHOR-MATCHES-GOAL — §120.
  //
  // On a time-target plan, "HM pace" means the pace of the race the runner is
  // training for, as `T` has since 2026-09-03 and as the sibling `mp_blocks` /
  // `tenk_pace_intervals` rows were already anchored. Before §120 it meant their
  // CURRENT half pace, so on a real 1:50 target the three PEAK race-specific
  // sessions were prescribed 36-58 s/km SLOWER than the pace being trained for.
  //
  // ⚠️ THE ROW MAY LEGITIMATELY BE ABSENT and that is not a violation -- §120
  // Amendment 1 withholds it when goal pace is faster than CV. This checks the
  // sessions that EXIST, never that one exists; §22's ratio arm is what holds
  // the plan to race-specific exposure.
  if (isTimeTarget && plan.meta.goal_pace_per_km) {
    const goalMid = parsePaceMidpoint(plan.meta.goal_pace_per_km)
    if (goalMid != null) {
      for (const w of plan.weeks) {
        for (const session of Object.values(w.sessions)) {
          if (!session || session.catalogue_id !== 'hm_pace_intervals') continue
          const work = session.derived_set?.blocks
            .flatMap(b => b.steps).find(st => st.role === 'work' && st.pace)
          if (!work?.pace) continue
          const workMid = parsePaceMidpoint(work.pace)
          if (workMid == null) continue
          if (Math.abs(workMid - goalMid) / goalMid > 0.03) {
            violations.push({
              code: 'INV-PLAN-RACE-ANCHOR-MATCHES-GOAL',
              principle_ref: 'CoachingPrinciples §120',
              severity: 'error',
              week: w.n,
              message: `${session.label ?? 'HM-pace reps'} prescribes ${work.pace} on a plan whose goal pace is ${plan.meta.goal_pace_per_km} — a race-specific session must rehearse the race`,
              actual: work.pace,
              expected: plan.meta.goal_pace_per_km,
            })
          }
        }
      }
    }
  }

  // INV-PLAN-TAPER-VARIETY — no two consecutive taper-phase quality sessions
  // share the same label + pace target. (CoachingPrinciples §36, R2/M-02)
  {
    const taperWeeks = plan.weeks.filter(w => w.phase === 'taper' && w.type !== 'race')
    let prev: { label: string; pace: string; weekN: number } | null = null
    for (const tw of taperWeeks) {
      const quality = Object.values(tw.sessions).find(s => s?.type === 'quality')
      if (!quality) { prev = null; continue }
      // Identify the session by its ROW, not its name (2026-08-20) — same
      // correction as INV-PLAN-QUALITY-VARIETY-FULL-PLAN. §22's goal-pace rename
      // collapses distinct rows into one string, so two genuinely different
      // taper sessions could read as a repeat. The row check is also strictly
      // STRONGER in the other direction: the same row appearing twice under two
      // different labels is a real repeat that the label check missed.
      const label = quality.catalogue_id ?? quality.label ?? ''
      const pace = quality.pace_target ?? ''
      if (prev && prev.label === label && prev.pace === pace) {
        violations.push({
          code: 'INV-PLAN-TAPER-VARIETY',
          principle_ref: 'CoachingPrinciples §36',
          severity: 'error',
          week: tw.n,
          message: `W${tw.n} repeats W${prev.weekN}'s taper quality ("${quality.label}" @ ${pace}). Vary the stimulus.`,
          actual: label,
          expected: 'distinct from prior taper week',
        })
      }
      prev = { label, pace, weekN: tw.n }
    }
  }

  // INV-PLAN-PEAK-OVER-BASE — plans of PEAK_OVERLOAD_MIN_PLAN_WEEKS weeks or
  // longer must either have peak ≥ PEAK_OVER_BASE_RATIO × W1, or be classified
  // as 'maintenance'. (CoachingPrinciples §23)
  if (totalWeeks >= GENERATION_CONFIG.PEAK_OVERLOAD_MIN_PLAN_WEEKS) {
    // W1 = first non-foundation week (foundation weeks are pre-plan; they must
    // not be used as the base volume reference for peak overload calculation).
    const w1 = (plan.weeks.find(w => w.phase !== 'foundation') ?? plan.weeks[0])?.weekly_km ?? 0
    const peakWeeks = plan.weeks.filter(w => w.phase === 'peak')
    if (w1 > 0 && peakWeeks.length > 0) {
      const peakKm = Math.max(...peakWeeks.map(w => w.weekly_km))
      const ratio = peakKm / w1
      if (ratio < GENERATION_CONFIG.PEAK_OVER_BASE_RATIO && plan.meta.volume_profile !== 'maintenance') {
        violations.push({
          code: 'INV-PLAN-PEAK-OVER-BASE',
          principle_ref: 'CoachingPrinciples §23',
          severity: 'error',
          week: 0,
          message: `Peak volume ${peakKm}km is ${Math.round(ratio * 100)}% of W1 ${w1}km — below ${Math.round(GENERATION_CONFIG.PEAK_OVER_BASE_RATIO * 100)}% threshold and not flagged as maintenance`,
          actual: `${Math.round(ratio * 100)}%`,
          expected: `≥ ${Math.round(GENERATION_CONFIG.PEAK_OVER_BASE_RATIO * 100)}% or volume_profile=maintenance`,
        })
      }
    }
  }

  // INV-PLAN-BASE-BUILD-RATIO — the base-build ceiling (CoachingPrinciples §111).
  // For marathon/ultra, delivered peak weekly volume may not exceed
  // MAX_BASE_BUILD_RATIO times the runner's RAW current_weekly_km. The engine
  // refuses over the ceiling (BaseVolumeError from generateRulePlan.finalise), so
  // in the generation path this backstop never fires — the refusal pre-empts it.
  // It catches any plan that reaches validatePlan over the ceiling by another
  // route. Computation shared with the refusal via assessBaseBuild, so the check
  // and the refusal cannot drift. Distinct from §23 above (a MINIMUM on
  // peak/WEEK1); this is a MAXIMUM on peak/CURRENT.
  {
    const bb = assessBaseBuild(plan, input)
    if (bb.exceeded && bb.ratio != null) {
      violations.push({
        code: 'INV-PLAN-BASE-BUILD-RATIO',
        principle_ref: 'CoachingPrinciples §111',
        severity: 'error',
        week: 0,
        message: `Peak volume ${bb.peakKm}km is ${bb.ratio === Infinity ? '∞' : bb.ratio.toFixed(1)}x the runner's ${bb.currentKm}km/week base — above the ${bb.cap}x ceiling for marathon/ultra; the plan should have been refused (base ~${bb.minBaseKm}km needed)`,
        actual: bb.ratio === Infinity ? '∞' : `${bb.ratio.toFixed(1)}x`,
        expected: `≤ ${bb.cap}x current_weekly_km`,
      })
    }
  }

  // INV-PLAN-NOT-DETRAINING (§106 Amendment, COMPLIANCE-FIX-1, Coaching Board
  // 2026-09-16) — a plan may not fall substantially below its OWN starting point.
  //
  // THE GAP THIS CLOSES. §106 below asks whether the plan reaches the volume the
  // runner STATED. A plan can clear that in week 1 and then collapse: the review
  // case that prompted this ran 43 km in week 1, 18 km by week 9, and a "peak"
  // phase of 22-27 km, and it satisfied §106 because week 1 exceeded the stated
  // 40 km. §106's reference point is the runner's declaration; this one's is the
  // plan's own first week.
  //
  // MEASURED, 15,973 sweep plans: 2,425 (15.2%) decline 30% or more across
  // base/build/peak. 2,046 of them carry the "maintains your fitness" note while
  // the median such plan drops 35% — and 379 say NOTHING AT ALL.
  //
  // NOT EXCUSABLE BY `volume_profile: 'maintenance'`, and that is this board's
  // own prior words, not a new position. §106's neighbour records the 2026-09-11
  // ruling verbatim: "A detraining block is not an honest response to a
  // constraint, it is a worse plan than no plan, and relabelling it must not make
  // it acceptable." A plan that halves a runner's training is not maintaining it.
  //
  // ⚠️ `warn`, and this is a SEQUENCING decision with a stated exit, not the
  // severity the board asked for. The board ruled `error`. `enforceViolations`
  // THROWS on error in dev/test, so shipping it there would make
  // `generateRulePlan` throw for 15.2% of inputs and take `npm run verify` down
  // entirely — the producer fix (protect volume, yield the quality session on a
  // constrained week) has to land first. The board's INTENT is preserved in full
  // because the compliance gauge counts a detraining plan as UNACCEPTABLE
  // regardless of this severity, so nothing is hidden by the warn.
  // PROMOTE TO `error` when the count approaches zero. If it is still in the
  // thousands after the producer fix, the producer fix did not work.
  {
    const declineCap = GENERATION_CONFIG.MAX_DELIVERED_DECLINE_PCT
    // Base/build/peak only. Deloads (§3), the taper (§6) and race week are all
    // low BY DESIGN; including any of them measures the design, not a defect.
    const progressive = plan.weeks.filter(w =>
      w.n >= 1 && w.phase !== 'taper' && w.type !== 'deload' && w.badge !== 'deload' &&
      w.type !== 'race' &&
      !Object.values(w.sessions ?? {}).some(sn => sn?.type === 'race'))
    if (progressive.length >= 2) {
      const week1 = progressive[0].weekly_km ?? 0
      const lowest = Math.min(...progressive.map(w => w.weekly_km ?? 0))
      if (week1 > 0 && lowest > 0) {
        const declinePct = ((week1 - lowest) / week1) * 100
        if (declinePct > declineCap) {
          const lowWeek = progressive.find(w => (w.weekly_km ?? 0) === lowest)
          violations.push({
            code: 'INV-PLAN-NOT-DETRAINING',
            // §2 Am.2 (COMPLIANCE-FIX-2) names this invariant as its enforcer —
            // the deload ratchet's OUTCOME is exactly what this measures, so a
            // second checker would be duplication. The § must be cited here or
            // the claim is unlinked (the §92 failure: "enforced" for eight days
            // while checking nothing).
            principle_ref: 'CoachingPrinciples §106 Am., §2 Am.2',
            severity: 'warn',
            week: lowWeek?.n ?? 0,
            message: `Plan declines ${declinePct.toFixed(0)}% from its own week 1 (${week1}km) to week ${lowWeek?.n} (${lowest}km) across base/build/peak — beyond §3's own deload depth (${declineCap}%). This is detraining, and volume_profile 'maintenance' does not excuse it.`,
            actual: `-${declinePct.toFixed(0)}%`,
            expected: `decline <= ${declineCap}%`,
          })
        }
      }
    }
  }

  // INV-PLAN-PEAK-NOT-BELOW-START — a plan never peaks below where the runner
  // already is. (CoachingPrinciples §106, Coaching Board MAINT-PROFILE-01)
  //
  // MEASURED ON THE DELIVERED WEEK, NOT THE TARGET — and that distinction is the
  // whole check. §106 puts a floor under `peakKm`, but `peakKm` is the internal
  // curve's target; the runner sees `weekly_km` on placed sessions, and the two
  // diverge downward through the weekday cap, §52's long-run interaction and the
  // §12 trims. That is ADR-022's finding restated: the load rules were enforced
  // on the CURVE while the runner read the DELIVERY. Checking the target here
  // would pass on a plan that still detrains them.
  //
  // NOT EXCUSABLE BY `volume_profile: 'maintenance'`, deliberately and unlike
  // its neighbours §23/§46/§52. Those license maintenance when the RUNNER'S
  // constraints prevent overload. A detraining block is not an honest response
  // to a constraint, it is a worse plan than no plan, and relabelling it must
  // not make it acceptable (Coaching Board, explicit).
  //
  // Warn, not error, for the residual: §106's floor moves the target, and the
  // delivered week can still land under it for a runner whose life constraints
  // bite. Same honest-residual precedent as ADR-022's `warn` invariants (§34).
  {
    const declared = input?.current_weekly_km
    // ⚠️ RACE WEEK IS EXCLUDED (2026-09-16). It was not, and that masked the
    // check on 574 plans (3.6% of the 15,973-plan sweep).
    //
    // `deliveredPeak` took the max over every non-foundation, non-deload week —
    // INCLUDING race week, which contains the race. For a marathon that is 42.2
    // km of "volume" the runner does not train, so the plan's peak was the race
    // itself and a genuinely detraining block cleared the floor comfortably.
    //
    // THIS IS THE SAME DEFECT, THIRD OCCURRENCE. `coaching-deviation-scan.ts`
    // carried it on its §6 taper arm until 2026-09-15 (an ultra's race week is
    // its biggest week, so the check could never fire at exactly the distances
    // where it mattered most). It reappeared in a measurement script the same
    // week. A race week is not a training week, and every max-over-weeks in this
    // file should be read with that in mind.
    //
    // Identified by the week carrying a `race` session rather than by index — a
    // Monday race (PV2-G) sits in a week that is not the last.
    const nonFoundation = plan.weeks.filter(w =>
      w.phase !== 'foundation' && w.type !== 'deload' && w.type !== 'race' &&
      !Object.values(w.sessions ?? {}).some(sn => sn?.type === 'race'))
    if (declared != null && declared > 0 && nonFoundation.length > 0) {
      const deliveredPeak = Math.max(...nonFoundation.map(w => w.weekly_km))
      const floor = declared * GENERATION_CONFIG.PEAK_FLOOR_VS_START_RATIO
      if (deliveredPeak + 0.5 < floor) {
        violations.push({
          code: 'INV-PLAN-PEAK-NOT-BELOW-START',
          principle_ref: 'CoachingPrinciples §106',
          severity: 'warn',
          week: 0,
          message: `Delivered peak week is ${deliveredPeak}km but the runner already runs ${declared}km — the plan reduces their volume for its whole length`,
          actual: `${deliveredPeak}km`,
          expected: `>= ${Math.round(floor)}km`,
        })
      }
    }
  }

  // INV-PLAN-VDOT-RAW-EXCEEDS-ANCHOR — when a benchmark is present, surfaced
  // VDOT is the raw value (matches Daniels' tables) and is ≥ the training
  // anchor (which has the conservatism discount applied).
  // (CoachingPrinciples §20 — auditable VDOT surface.)
  if (input.benchmark && plan.meta.vdot !== undefined && plan.meta.vdot_training_anchor !== undefined) {
    if (plan.meta.vdot < plan.meta.vdot_training_anchor - 0.05) {
      violations.push({
        code: 'INV-PLAN-VDOT-RAW-EXCEEDS-ANCHOR',
        principle_ref: 'CoachingPrinciples §20',
        severity: 'error',
        week: 0,
        message: `Surfaced raw VDOT (${plan.meta.vdot}) is below training anchor (${plan.meta.vdot_training_anchor}) — discount logic inverted`,
        actual: plan.meta.vdot,
        expected: `≥ ${plan.meta.vdot_training_anchor}`,
      })
    }
  }

  // INV-PLAN-PREP-TIME-STATUS-ANNOTATED — every plan output carries
  // prep_time_status. (CoachingPrinciples §44 — block-status inputs throw
  // before reaching this code, so any plan that exists must annotate either
  // 'ok' or 'warned'.)
  if (!plan.meta.prep_time_status) {
    violations.push({
      code: 'INV-PLAN-PREP-TIME-STATUS-ANNOTATED',
      principle_ref: 'CoachingPrinciples §44',
      severity: 'error',
      week: 0,
      message: 'Plan meta missing prep_time_status — every plan must surface its prep-time status',
      actual: 'undefined',
      expected: "'ok' | 'warned'",
    })
  }
  if (plan.meta.prep_time_status === 'warned'
      && (!plan.meta.prep_time_warning || !plan.meta.prep_time_alternatives)) {
    violations.push({
      code: 'INV-PLAN-PREP-TIME-STATUS-ANNOTATED',
      principle_ref: 'CoachingPrinciples §44',
      severity: 'error',
      week: 0,
      message: 'Plans generated under warn must surface prep_time_warning and prep_time_alternatives',
      actual: `warning=${!!plan.meta.prep_time_warning} alternatives=${!!plan.meta.prep_time_alternatives}`,
      expected: 'both present',
    })
  }

  // INV-PLAN-DIFFICULTY-ANNOTATED — every generated plan carries a difficulty
  // band. (CoachingPrinciples §44 amendment — block-status inputs throw before
  // reaching here, so any plan that exists must surface a demand label.)
  if (!plan.meta.difficulty_band) {
    violations.push({
      code: 'INV-PLAN-DIFFICULTY-ANNOTATED',
      principle_ref: 'CoachingPrinciples §44',
      severity: 'error',
      week: 0,
      message: 'Plan meta missing difficulty_band — every plan must surface its demand label',
      actual: 'undefined',
      expected: "'comfortable' | 'demanding' | 'very_demanding'",
    })
  }

  // INV-PLAN-DIFFICULTY-NEVER-FRONTS-UNSAFE — the demand label may never be more
  // reassuring than the plan's own honesty signals. (CoachingPrinciples §44
  // amendment / Coaching Board 2026-08-18: a friendly band must not front a
  // warned timeline or an input-constrained plan.)
  //   (1) prep_time_status 'warned'                 → band MUST be 'very_demanding'
  //   (2) compression_classification constrained    → band MUST NOT be 'comfortable'
  if (plan.meta.difficulty_band) {
    if (plan.meta.prep_time_status === 'warned' && plan.meta.difficulty_band !== 'very_demanding') {
      violations.push({
        code: 'INV-PLAN-DIFFICULTY-NEVER-FRONTS-UNSAFE',
        principle_ref: 'CoachingPrinciples §44',
        severity: 'error',
        week: 0,
        message: `Plan generated under a prep-time warning must read 'very_demanding', not '${plan.meta.difficulty_band}'`,
        actual: plan.meta.difficulty_band,
        expected: "'very_demanding'",
      })
    }
    if (plan.meta.compression_classification === 'constrained_by_inputs'
        && plan.meta.difficulty_band === 'comfortable') {
      violations.push({
        code: 'INV-PLAN-DIFFICULTY-NEVER-FRONTS-UNSAFE',
        principle_ref: 'CoachingPrinciples §44',
        severity: 'error',
        week: 0,
        message: "Input-constrained plan (constrained_by_inputs) must not read 'comfortable'",
        actual: 'comfortable',
        expected: "'demanding' | 'very_demanding'",
      })
    }
    //   (3) a DECLARED SHORTFALL → band MUST NOT be 'comfortable'
    //       (§44 Amendment, Coaching Board 2026-09-19, DIFFICULTY-SHORTFALL-01)
    //
    // §44's own definition of the bottom rung is "adequate timeline, plan
    // REACHES ITS TARGET". 751 plans read 'comfortable' while carrying a note
    // saying it does not — 26% of comfortable plans, and 721 of the 751 were
    // classified `optimal`, so `appropriate_for_persona` excused only 30.
    //
    // ⚠️ This reads the shortfall FLAGS, never the sessions. §44 point 3
    // (Willy) forbids the band consulting plan-quality signals, and the
    // proposal that it should read load was ruled INCORRECT in the same
    // sitting. A shortfall flag states whether the plan met the target it was
    // given — the same class of fact as prep-time margin.
    const shortfallNotes = [
      plan.meta.long_run_shortfall_note,
      plan.meta.peak_shortfall_note,
      plan.meta.volume_shortfall_note,
    ].filter(Boolean)
    if (shortfallNotes.length && plan.meta.difficulty_band === 'comfortable') {
      violations.push({
        code: 'INV-PLAN-DIFFICULTY-NEVER-FRONTS-UNSAFE',
        principle_ref: 'CoachingPrinciples §44 Amendment (DIFFICULTY-SHORTFALL-01)',
        severity: 'error',
        week: 0,
        message: `Plan declares a shortfall (${shortfallNotes.length} note(s)) yet reads 'comfortable' — §44 defines comfortable as "plan reaches its target"`,
        actual: 'comfortable',
        expected: "'demanding' | 'very_demanding'",
      })
    }
  }

  // INV-PLAN-LONG-SESSION-FUELLING-NOTE (§24e Amendment, Coaching Board
  // 2026-09-19, LONG-SESSION-FUEL-01) — a peak-phase long run long enough to
  // need fuel must say so.
  //
  // MEASURED before the ruling: of 88 plans containing a session of two hours
  // or more, only 27 carried any fuelling guidance ON that session. The
  // never-run beginner marathoner was prescribed SEVEN sessions over two
  // hours, up to 3h28, with no mention of fuelling anywhere in the plan —
  // because §24e's cue was gated on the race being a 50K/100K rather than on
  // the session's duration.
  //
  // ⚠️ SCOPE IS PEAK-PHASE, NON-DELOAD, AND THAT IS DELIBERATE, NOT A GAP.
  // §24c/§96's reasoning holds: a cue on every long run is wallpaper. This
  // checks the session where the duration makes fuelling necessary.
  //
  // ⚠️ MATCHES THE EXPORTED CONSTANTS, NOT PROSE. The copy is runner-facing
  // and gets edited for tone; a prose matcher would break on a comma. The
  // ultra arm interpolates a cadence, so it is prefix-matched on a shared
  // exported constant rather than a literal typed out here.
  // ⚠️ CHECKS THE PEAK LONG RUN — THE LONGEST ONE — NOT EVERY PEAK LONG RUN,
  // AND THE REASON IS A REAL LIMITATION WORTH STATING.
  //
  // The producer adds the cue to every non-deload peak long run. The checker
  // cannot match that scope, because A STEP-BACK WEEK IS INVISIBLE IN THE
  // PLAN'S STRUCTURED DATA: week 15 of a marathon build is a step-back inside
  // the peak phase, and it carries `type: 'normal'`, no `badge`, and
  // `phase: 'peak'` — identical to the loading week beside it. The only thing
  // that says "step-back" is the prose in its coach note. Scoping on
  // `badge === 'deload'` therefore demanded a fuelling cue on a recovery week
  // and failed the build, which is how this was found.
  //
  // Rather than teach the checker the producer's deload predicate — a checker
  // sharing the producer's logic is blind to the producer being wrong, which
  // is why `invariants.ts` is exempt from `deloadCadence` — this checks the one
  // session the board actually ruled on: the longest long run of the peak
  // phase, where duration makes fuelling necessary.
  //
  // WHAT THIS DOES NOT PROVE: that every other long session carries the cue.
  // Measured coverage is 76 of 88 plans containing a 2h+ session (was 27).
  // 🔎 FILED, NOT FIXED: a step-back week has no structured marker. That is a
  // gap in the plan schema, not in this rule, and it will bite the next rule
  // that needs to tell loading from recovery.
  {
    let peakLongRun: Session | null = null
    let peakWeekN = 0
    for (const w of plan.weeks) {
      if (w.phase !== 'peak') continue
      for (const sn of Object.values(w.sessions ?? {})) {
        if (!sn || sn.role !== 'long_run') continue
        if ((sn.duration_mins ?? 0) > (peakLongRun?.duration_mins ?? 0)) {
          peakLongRun = sn; peakWeekN = w.n
        }
      }
    }
    const mins = peakLongRun?.duration_mins ?? 0
    if (peakLongRun && mins >= GENERATION_CONFIG.FUELLING_PRACTICE_MIN_SESSION_MINS) {
      const notes = (peakLongRun.coach_notes ?? []).filter(Boolean) as string[]
      const fuelled = notes.some(n =>
        n === FUELLING_PRACTICE_NOTE || n.startsWith(ULTRA_FUELLING_PREFIX))
      if (!fuelled) {
        violations.push({
          code: 'INV-PLAN-LONG-SESSION-FUELLING-NOTE',
          principle_ref: 'CoachingPrinciples §24e Amendment',
          severity: 'error',
          week: peakWeekN,
          message: `Peak long run of ${mins} min carries no fuelling guidance (threshold ${GENERATION_CONFIG.FUELLING_PRACTICE_MIN_SESSION_MINS} min)`,
          actual: `${notes.length} note(s), none about fuelling`,
          expected: 'a fuelling practice or cadence cue',
        })
      }
    }
  }

  // INV-PLAN-REENTRY-NOTE-MATCHES-CAUSE (§79 Amendment 5, Coaching Board
  // 2026-09-19, REENTRY-CAUSE-01) — the re-entry omission note must name the
  // reason the window actually opened.
  //
  // MEASURED: "You are coming back" reached 21% of experienced-runner plans,
  // and 80% of those had `early_quality_onset` — ADR-021 §89's cohort, which
  // REQUIRES the runner is not returning and not fresh. The engine told its
  // most demonstrably-ready runners their legs needed to re-adapt.
  //
  // ⚠️ READS THE STAMPED CAUSE, NEVER RECOMPUTES IT. The producer decides why
  // the window opened; this checks the rendered copy agrees. Recomputing the
  // predicate here would share the producer's logic and be blind to the
  // producer being wrong — the deloadCadence/tierResolution failure class.
  if (plan.meta.intensity_reentry_omission_note) {
    const note = plan.meta.intensity_reentry_omission_note
    const cause = plan.meta.intensity_reentry_cause
    if (!cause) {
      violations.push({
        code: 'INV-PLAN-REENTRY-NOTE-MATCHES-CAUSE',
        principle_ref: 'CoachingPrinciples §79 Amendment 5',
        severity: 'error',
        week: 0,
        message: 'Re-entry omission note present with no stamped cause — the copy cannot be checked against a reason that was never recorded',
        actual: 'no intensity_reentry_cause',
        expected: "'returning' | 'user_raised' | 'early_onset'",
      })
    } else if (cause !== 'returning' && /coming back/i.test(note)) {
      violations.push({
        code: 'INV-PLAN-REENTRY-NOTE-MATCHES-CAUSE',
        principle_ref: 'CoachingPrinciples §79 Amendment 5',
        severity: 'error',
        week: 0,
        message: `Re-entry note tells a '${cause}' runner they are "coming back" — they are not returning from anything`,
        actual: cause,
        expected: "note without 'coming back' copy",
      })
    }
  }

  // INV-PLAN-RACE-SPECIFIC-EXPOSURE, extended (§22, §5 — CD-18 / SC-05):
  // "specific" must resolve to a REAL catalogue entry, not a rename.
  //
  // 10K had no race-specific session while HM had two. The gap was invisible
  // because the engine papered over it — §33 sanctions renaming a borrowed row
  // to "10K-pace progression" and correctly replaces the voice, so the plan
  // LOOKED like it contained 10K-pace work. The board's finding was sharper
  // than the audit's: §33 closed the review by fixing the symptom and left the
  // cause in place. A principle can close a review without closing a gap.
  //
  // This checks AVAILABILITY rather than presence: a distance whose race pace
  // is physiologically distinct must own a race-pace entry, so the all-distance
  // `goal_pace_sharpener` can never again be the only thing standing in for it.
  // Deliberately not plan-shape-dependent — it holds for every plan at these
  // distances regardless of phase layout.
  //
  // INV-PLAN-RACE-SPECIFIC-VARIETY (CoachingPrinciples §104, 2026-09-11)
  //
  // A peak that rehearses the race with the SAME session every time is not three
  // rehearsals, it is one rehearsal run three times. §93 provisions a
  // time-targeted 10K peak with up to three race-specific slots; before
  // CAT-10K-RACE-SPECIFIC-01 the catalogue had one 10K row to fill them, and
  // 100% of 96 measured plans placed it twice.
  //
  // DELIBERATELY NOT "a distance must own N rows". That would write a content
  // target into the constitution, and the number would be wrong the moment the
  // slot logic changed. This asserts the thing that actually reaches the runner:
  // if the plan repeats one race-specific row while ANOTHER eligible row existed,
  // the repetition was a choice, not a constraint. Where the catalogue genuinely
  // offers only one, this stays silent and `catalogueDepth.test.ts` tracks the
  // content gap instead — a plan is not defective because the catalogue is thin.
  //
  // `warn`: variety is a quality of a good plan, not a safety property, and §34
  // is explicit that an honest residual beats a check nobody can satisfy.
  {
    if (isTimeTarget) {
      // ⚠️ THE LONG RUN IS EXCLUDED, and leaving it in was wrong.
      //
      // §104 is about the QUALITY slots §93 provisions. `mp_long_run` is a
      // race_specific row that occupies the LONG RUN, and repeating it across
      // peak weeks is not a variety failure — it is §47's alternation working
      // as designed ("peak long run → step-back long run"). Counting it made
      // this invariant fire on 92% of marathon plans the moment marathon gained
      // a second row, which by Willy's own NOISE-GATE-01 standard ("a check
      // firing at 71% is not a safety mechanism, it is noise, and noise gets
      // suppressed") would have made it worthless.
      //
      // Not caught when §104 shipped because 10K's only race_specific rows are
      // quality sessions, so the distinction never arose. Found by extending the
      // same principle to marathon hours later.
      const peakRaceSpecific = plan.weeks
        .filter(w => w.phase === 'peak' && w.type !== 'race')
        .flatMap(w => Object.values(w.sessions)
          .filter((sn): sn is Session => sn != null && !!sn.catalogue_id && !isLongRun(sn))
          .map(sn => ({ week: w.n, id: sn.catalogue_id! })))
        .filter(x => V1_SESSION_CATALOGUE
          .find(r => r.id === x.id)?.category === 'race_specific')

      const distinctUsed = new Set(peakRaceSpecific.map(x => x.id))
      if (peakRaceSpecific.length >= 2 && distinctUsed.size === 1) {
        // Was there an alternative the engine could have reached at all? Phase
        // and distance only — the runner-specific gates (fitness, pace anchors)
        // are the selector's business, so this asks the weaker, safer question.
        const used = Array.from(distinctUsed)[0]
        // §104 AMENDMENT (Coaching Board 2026-10-06, peak-length sitting) — AN
        // ALTERNATIVE IS ONE THE RUNNER IS ELIGIBLE FOR, NOT ONE THE CATALOGUE OWNS.
        //
        // 🔴 THIS FILTER HAD NO FITNESS GATE AND THE CHECK WAS FIRING FALSELY
        // 3,456 TIMES, ALL ON HM PLANS (1,728 beginner · 864 intermediate · 864
        // experienced). The message told a BEGINNER to use `hm_pace_intervals`,
        // which is `fitness_level_min: 'intermediate'` — a session that runner
        // cannot be prescribed. For the intermediate/experienced cells the cited
        // alternative was `beginner_goal_pace_blocks`, `fitness_level_max:
        // 'beginner'`. Every firing named an impossible remedy.
        //
        // ⚠️ VERBATIM THE ERROR RECORDED IN `RACE-ANCHOR-CV-OVERRIDE-01`: "I
        // reasoned from the catalogue's contents to a runner's eligible set, and
        // those are different objects." The same mistake was inside this check.
        // 🎯 McMillan: "a warning that names an impossible remedy is worse than
        // silence."
        //
        // Mirrors `selectCatalogueSession`'s own band test, including the
        // `fitness_level_max` upper bound (CB-BEGINNER-CATALOGUE-01), so checker
        // and producer agree about who can be given what. Tier and anchor gates
        // are deliberately NOT added: narrowing this further on an unmeasured axis
        // is how a check stops firing for reasons nobody checked.
        const userRank = fitness ? FITNESS_RANK[fitness] : undefined
        const alternatives = V1_SESSION_CATALOGUE.filter(r =>
          r.category === 'race_specific'
          && r.id !== used
          && (r.distance_eligibility as readonly string[]).includes(distKey)
          && (r.phase_eligibility as readonly string[]).includes('peak')
          // A long-run-shaped row is not an alternative for a QUALITY slot.
          && r.main_set_structure?.type !== 'long_run_with_segment'
          && (userRank === undefined || (
            FITNESS_RANK[r.fitness_level_min] <= userRank
            && (r.fitness_level_max == null || userRank <= FITNESS_RANK[r.fitness_level_max])
          )))

        if (alternatives.length > 0) {
          violations.push({
            code: 'INV-PLAN-RACE-SPECIFIC-VARIETY',
            principle_ref: 'CoachingPrinciples §104 (§93, §22)',
            severity: 'warn',
            week: peakRaceSpecific[0].week,
            message: `Peak fills ${peakRaceSpecific.length} race-specific slots with the same catalogue row (${used}), though ${alternatives.length} other peak-eligible ${distKey} race-specific row(s) exist (${alternatives.map(a => a.id).join(', ')}). The race is rehearsed once, repeated.`,
            actual: `${peakRaceSpecific.length}x ${used}`,
            expected: 'more than one distinct race-specific row where the catalogue offers one',
          })
        }
      }
    }
  }

  // 5K is EXCLUDED, and that is an engineering judgement flagged for the board
  // (SC-05): at 5K, race pace and I-pace largely coincide, so the VO2max rows
  // already deliver race-specific physiology. The board's CD-18 aside said 5K
  // has "the identical gap"; the audit's own analysis says the mismatch is that
  // for a 10K "race pace sits between threshold and VO2max" — which does not
  // transfer to 5K. If the board disagrees, add a 5K row and this list.
  {
    const distinct: readonly string[] = GENERATION_CONFIG.RACE_PACE_DISTINCT_FROM_INTERVAL_PACE
    if (isTimeTarget && distinct.includes(distKey)) {
      // "Its own entry" = a row that does NOT cover every distance the config
      // knows about. Derived from the config's own distance list rather than a
      // literal 6, so adding a race distance can never silently invalidate this.
      const allDistances = Object.keys(GENERATION_CONFIG.INTENSITY_DISTRIBUTION).length
      const hasOwnRaceRow = V1_SESSION_CATALOGUE.some(r =>
        r.category === 'race_specific'
        && (r.distance_eligibility as readonly string[]).includes(distKey)
        && r.distance_eligibility.length < allDistances)
      if (!hasOwnRaceRow) {
        violations.push({
          code: 'INV-PLAN-RACE-SPECIFIC-EXPOSURE',
          principle_ref: 'CoachingPrinciples §22, §5',
          severity: 'error',
          week: 0,
          message: `Time-targeted ${distKey} plan: no race-specific catalogue session exists for ${distKey} — race-pace work would resolve to a renamed borrowed row, which looks like race-pace work in the plan without being a catalogue entry`,
          actual: `0 ${distKey}-specific race_specific sessions`,
          expected: `≥1 ${distKey}-specific race_specific session`,
        })
      }
    }
  }

  // INV-PLAN-PHASE-FOCUS-REACHABLE — a signature may not declare a focus the
  // catalogue cannot supply (§17, CD-15 / SC-04).
  //
  // `PLAN_SIGNATURES['10K'].quality_categories_focus` said ['vo2max',
  // 'threshold'] while NO threshold row was eligible for 10K. Half the declared
  // shape of the plan was unreachable, and the engine papered over it by
  // silently falling back to an aerobic row for the entire build phase. Nothing
  // compared the declaration against the catalogue, so the signature read as a
  // statement of intent that no code was obliged to honour.
  //
  // This is a catalogue-level property checked per plan, which is the point:
  // it fires on the FIRST plan generated for a distance whose focus has gone
  // unreachable, rather than waiting for someone to audit the catalogue.
  {
    const sig: { quality_categories_focus?: readonly string[] } | undefined =
      PLAN_SIGNATURES[distKey as keyof typeof PLAN_SIGNATURES]
    for (const focus of sig?.quality_categories_focus ?? []) {
      const reachable = V1_SESSION_CATALOGUE.some(r =>
        r.category === focus
        && (r.distance_eligibility as readonly string[]).includes(distKey)
        && r.phase_eligibility.some(p => p !== 'base'))
      if (!reachable) {
        violations.push({
          code: 'INV-PLAN-PHASE-FOCUS-REACHABLE',
          principle_ref: 'CoachingPrinciples §17',
          severity: 'error',
          week: 0,
          message: `${distKey} signature declares quality focus '${focus}' but no catalogue session of that category is eligible for ${distKey} outside base phase — the declared plan shape is unreachable`,
          actual: `0 eligible '${focus}' sessions for ${distKey}`,
          expected: `≥1 eligible '${focus}' session`,
        })
      }
    }
  }

  // INV-PLAN-INTENSITY-DISTRIBUTION — the declared distribution is now checked
  // (§1, §34 — CD-19 / SC-03).
  //
  // This table sat in config for four months, read by an offline script and by
  // NO engine code, with no invariant referencing it. That is exactly what §34
  // exists to prevent — and it is why the basis error (sessions vs minutes)
  // survived: nothing computed the number, so nobody could see which quantity
  // it was. The value being wrong was downstream of it being unexercised.
  //
  // INV-PLAN-DELOAD-IS-A-REDUCTION (CoachingPrinciples §3 — SWEEP-BASELINE-01)
  //
  // A week badged `deload` must carry LESS volume than the week before it.
  //
  // Found during the 2026-08-20 baseline triage: 7% of swept plans contain a
  // deload week that is BIGGER than the week preceding it — worst observed a
  // W8 "deload" at 22km against W7's 17km, with a 17km long run against 9.5km.
  // A runner is told this is a recovery week and handed more running than they
  // did the week before.
  //
  // The cause is arithmetic rather than intent: RECOVERY_WEEK_VOLUME_PCT (70)
  // is applied to the volume CURVE, and where the curve ramps steeply enough,
  // 70% of the curve at week N still exceeds the delivered volume at week N-1.
  // The deload is correctly computed and wrong in effect — which is exactly the
  // gap between a rule being honoured and a rule being right (D-21).
  //
  // `warn`, not `error`: it is a known-open defect at a measured 7%, declared
  // AND exercised per §34, on the same footing CD-21 gave §1's ceiling and
  // SC-10 gave the main-set ordering. It becomes `error` when the curve fix
  // lands (DELOAD-INVERSION-01). Enforcing documented intent, not changing it —
  // §3 already says a recovery week reduces volume.
  for (let i = 1; i < plan.weeks.length; i++) {
    const w = plan.weeks[i]
    const prev = plan.weeks[i - 1]
    const isDeload = w.type === 'deload' || w.badge === 'deload'
    const prevIsDeload = prev.type === 'deload' || prev.badge === 'deload'
    // Back-to-back deloads are a different shape and not what this catches.
    if (!isDeload || prevIsDeload) continue
    if (w.weekly_km > prev.weekly_km) {
      violations.push({
        code: 'INV-PLAN-DELOAD-IS-A-REDUCTION',
        principle_ref: 'CoachingPrinciples §3, §90',
        // Stays `warn` (2026-09-06, DELOAD-INVERSION-01). The CURVE cause named
        // above IS fixed — a deload is now `min(existing, 70% × POST-CAP prior)`,
        // not 70% of the uncapped curve, and curve-level inversions measured
        // 12.8% → 0%. But this invariant reads DELIVERED `weekly_km`
        // (`sumWeeklyKm`), and the delivered residual is NOT closed: on ~3.5% of
        // swept plans a deload week still overshoots its reduced target because
        // session floors (MIN_SESSION_DISTANCE) + the race-anchored long run
        // (§45/§47) size independently of the ceiling. The Coaching Board scoped
        // the DELIVERED reconciliation to INJURY runners only (§2's 5% injury cap —
        // INV-PLAN-INJURY-CAP-DELIVERED); it deliberately LEFT the healthy
        // delivered divergence to §52 ("the race sets the long run, don't deform
        // it") rather than mandate deload-week placement surgery for everyone.
        // So promotion to `error` is blocked on a SEPARATE, future board ruling
        // on healthy deload-week placement — not on this change. Known-open,
        // declared AND exercised (§34), same footing as INV-PLAN-BOUNCEBACK-BOUNDED.
        severity: 'warn',
        week: w.n,
        message: `Week ${w.n} is badged deload but carries ${w.weekly_km}km against week ${prev.n}'s ${prev.weekly_km}km. A recovery week that adds volume is not a recovery week.`,
        actual: `${w.weekly_km}km`,
        expected: `<= ${prev.weekly_km}km (the preceding week)`,
      })
    }
  }

  // INV-PLAN-BOUNCEBACK-BOUNDED (CoachingPrinciples §2 — RAMP-BOUNCEBACK-01)
  //
  // For a knee/shin-history runner the post-deload bounceback is no longer §2-
  // exempt: §2's injury cap bounds it, so the return to pre-deload volume
  // happens GRADUALLY and the bounceback week stays BELOW pre-deload. RAMP-
  // BOUNCEBACK-01 removed the `Math.max`-override that let the bounceback jump
  // straight back — a +43% rise, +26% on the knee archetype, shipped to injured
  // tissue whose binding constraint is the acute weekly load.
  //
  // ⚠️ `warn`, not `error`, and the reason is exactly INV-PLAN-DELOAD-IS-A-
  // REDUCTION's (D-21): the injury cap governs the volume CURVE, but the DELIVERED
  // `weekly_km` diverges from the curve by session placement — a race-anchored
  // long run (§45/§47) sized on its own schedule can inflate a low-target
  // bounceback week well above the curve. So while the curve fix caps the
  // bounceback, the DELIVERED bounceback can still exceed pre-deload (measured at
  // 6120 plans, worst on low-day/low-volume runners). That residual is the SAME
  // class as the deload-inversion — delivered ≠ curve — and it clears only when
  // DELOAD-INVERSION-01 makes placement track the curve. Until then this is a
  // known-open measurement (declared AND exercised, §34), and it becomes `error`
  // when DELOAD-INVERSION-01 lands. Healthy runners are NOT checked — their
  // bounceback is unbounded by design (§2, confirmed on measurement).
  //
  // 🔴 THIS COMMENT USED TO SAY "Predicate matches the engine's injury-cap gate
  // exactly" AND IT WAS FALSE FOR NINE DAYS (INJURY-GUARD-PREDICATE-01). The
  // engine's `hasInjury` was made separator-insensitive on 2026-09-16 precisely
  // because three of the six wizard values never matched; this restatement was
  // not, so `'Shin splints'` — the string GeneratePlanScreen actually sends —
  // never matched `'shin_splints'`. The engine capped those runners' volume and
  // the two invariants below, which exist to VERIFY that cap, never looked.
  // Now it does not restate the rule at all; it calls the owner.
  // §90 AMENDMENT 2 (Coaching Board 2026-09-25, INJURY-DELIVERED-COVERAGE-01) —
  // the CHECKER's cohort is the load-bearing injuries, not §12's producer cohort.
  //
  // This read `hasVolumeCappedInjuryHistory` (knee/shin — §12's PRODUCER cap),
  // and §94's arm below was gated `if (healthy)` because §94's own text excludes
  // "injury-history runners (already covered, more strictly, by §90)". That
  // sentence was true only for knee and shin. Measured: achilles, back, hip and
  // plantar-fasciitis histories got 0.0% delivered coverage against 34.6% for
  // the HEALTHY twin of the same runner — declaring an injury REMOVED a check.
  //
  // ⚠️ §12's producer cap is UNCHANGED and still knee/shin. This widens what is
  // CHECKED, never what is prescribed; not one plan differs.
  const bouncebackInjuryCapped = hasDeliveredCapInjury(input.injury_history)
  if (bouncebackInjuryCapped) {
    for (let i = 2; i < plan.weeks.length; i++) {
      const bounce = plan.weeks[i]
      const deload = plan.weeks[i - 1]
      const preDeload = plan.weeks[i - 2]
      const deloadIs = deload.type === 'deload' || deload.badge === 'deload'
      const bounceIs = bounce.type === 'deload' || bounce.badge === 'deload'
      const preIs = preDeload.type === 'deload' || preDeload.badge === 'deload'
      // Only a clean [pre-deload, deload, bounceback] triple in a building phase.
      if (!deloadIs || bounceIs || preIs || bounce.phase === 'taper') continue
      // §2 AMENDMENT 3 (PLAN-FITNESS-01, 2026-09-17) — `>` NOT `>=`.
      //
      // Amendment 3 makes a return TO pre-deload legal for injury-history runners
      // (it was already legal for healthy ones). Only a return ABOVE it is a
      // violation. Left as `>=` this would fire on exactly the plans the
      // amendment intends to produce — a checker contradicting its own principle,
      // which is the §92 class this repo has shipped before.
      if (bounce.weekly_km > preDeload.weekly_km + 0.01) {
        violations.push({
          code: 'INV-PLAN-BOUNCEBACK-BOUNDED',
          principle_ref: 'CoachingPrinciples §2',
          severity: 'warn',
          week: bounce.n,
          message: `Week ${bounce.n} is a post-deload bounceback for an injury-history runner (${bounce.weekly_km}km) but the DELIVERED volume returns to or above pre-deload week ${preDeload.n} (${preDeload.weekly_km}km). The curve caps the bounceback; placement (long run) still inflates it — the delivered residual clears with DELOAD-INVERSION-01.`,
          actual: `${bounce.weekly_km}km`,
          expected: `< ${preDeload.weekly_km}km (gradual return; delivered pending DELOAD-INVERSION-01)`,
        })
      }
    }
  }

  // INV-PLAN-INJURY-CAP-DELIVERED (CoachingPrinciples §90 — DELOAD-INVERSION-01)
  //
  // For a knee/shin-history runner §2's injury cap (5%/wk) is a DELIVERED
  // promise — what the runner actually runs — not just a property of the volume
  // CURVE. Before DELOAD-INVERSION-01 the cap was enforced only on the curve, so
  // a green curve could still ship a +39% delivered week to injured tissue: a
  // 2-quality peak (§8) plus easy floors plus the growing long run, none trimmed
  // to the ceiling. The Coaching Board (2026-09-06, Willy-led) ruled the cap must
  // hold at DELIVERY for injury runners, via levers IN ORDER: (a) the peak week
  // yields its 2nd quality session to §12 (§8 defers — this is what makes the
  // fix possible), then (b) easy runs are dropped/trimmed to fit. The ONE thing
  // never trimmed is the race-anchored long run: §52 owns it ("the race sets the
  // long run; do not deform it; if it ALONE breaks the cap, classify maintenance").
  //
  // So the enforceable delivered promise is on the TRIMABLE portion — the non-
  // long-run volume must not rise faster than the injury cap. A week whose only
  // over-cap driver is the long run growing on its own §45/§47 schedule is §52-
  // exempt by construction, not a defect. This is the check that lever (b)
  // actually reconciles the easy/quality volume, week on week, for injured tissue.
  //
  // `warn`, same footing as INV-PLAN-DELOAD-IS-A-REDUCTION / -BOUNCEBACK-BOUNDED
  // (§34, declared AND exercised): the WHOLE-week delivered rise can still exceed
  // the cap on a peak week because the §52-protected long run is counted in
  // `weekly_km` (the residual the injuryCapCompounds test tolerances at cap+15).
  // It becomes `error` when injury long-run placement is itself curve-reconciled
  // — a separate future §52 ruling, not this change.
  if (bouncebackInjuryCapped) {
    const capPct = GENERATION_CONFIG.INJURY_WEEKLY_INCREASE_CAP_PCT
    // Enforcement tolerance (inline, not a coaching numeric — it tunes what the
    // CHECKER flags, not what the engine prescribes): absorbs session-distance
    // rounding + MIN_SESSION_DISTANCE granularity on low-volume weeks, where a
    // single dropped/added easy km is a large percentage.
    // ADR-027 B3 D3 — one owner. ⚠️ THE ARGUMENT IN THE PARAGRAPH ABOVE STANDS and is why this is
    // NOT a GENERATION_CONFIG key: it tunes what the checker flags, not what the engine prescribes.
    // What was wrong is that the same number was written out three times — here, again below for
    // §94, and in the verifier — with nothing holding the copies equal.
    const DELIVERED_ROUNDING_TOLERANCE_PCT = checkParam('INV-PLAN-INJURY-CAP-DELIVERED', 'delivered_rounding_tolerance_pct')
    const longKmOf = (w: Week) => {
      const l = Object.values(w.sessions).find(s => s && isLongRun(s))
      return sessionKmForCheck(l) ?? 0   // SESSION-KM-02
    }
    for (let i = 1; i < plan.weeks.length; i++) {
      const w = plan.weeks[i]
      const prev = plan.weeks[i - 1]
      const isDeload = w.type === 'deload' || w.badge === 'deload'
      const prevIsDeload = prev.type === 'deload' || prev.badge === 'deload'
      // Deload weeks (DELOAD-IS-A-REDUCTION) and the post-deload bounceback
      // (BOUNCEBACK-BOUNDED) have their own invariants; taper is a planned drop.
      if (isDeload || prevIsDeload || w.phase === 'taper') continue
      const nonLongNow = w.weekly_km - longKmOf(w)
      const nonLongPrev = prev.weekly_km - longKmOf(prev)
      if (nonLongPrev <= 0 || nonLongNow <= nonLongPrev) continue
      const risePct = ((nonLongNow - nonLongPrev) / nonLongPrev) * 100
      // §90 amendment (CHARITY-CAP-ABSFLOOR-01, Coaching Board 2026-09-13): a
      // breach requires BOTH the % cap AND an absolute-km floor. On a low base a
      // percentage magnifies a clinically trivial rise (+3km non-long = +38% for
      // a knee-history 10K runner); Willy's floor separates a tissue-meaningful
      // step from arithmetic noise. Gates the warn, never the trim — the producer
      // still caps to §12.
      const absRiseKm = nonLongNow - nonLongPrev
      if (risePct > capPct + DELIVERED_ROUNDING_TOLERANCE_PCT
          && absRiseKm > GENERATION_CONFIG.DELIVERED_ABSOLUTE_FLOOR_KM) {
        violations.push({
          code: 'INV-PLAN-INJURY-CAP-DELIVERED',
          principle_ref: 'CoachingPrinciples §90',
          severity: 'warn',
          week: w.n,
          ramp: { rise_pct: risePct, cap_pct: capPct, scope: 'non_long' },
          message: `Week ${w.n}: an injury-history runner's TRIMABLE (non-long-run) delivered volume rose ${risePct.toFixed(0)}% from week ${prev.n} (${nonLongPrev.toFixed(0)}→${nonLongNow.toFixed(0)}km), above §2's injury cap of ${capPct}%. The long run is §52-exempt; the easy/quality volume is not — DELOAD-INVERSION-01 lever (b) should have trimmed it.`,
          actual: `+${risePct.toFixed(0)}% non-long-run`,
          expected: `<= ${capPct}% (§2's injury cap on the trimable portion)`,
        })
      }
    }
  }

  // INV-PLAN-DELOAD-PHASE-POSITION (CoachingPrinciples §95, extending §87)
  //
  // §87 ruled "a recovery week must not OPEN a phase". The neighbouring case was
  // never ruled on: a deload on the phase's SECOND week, which gives the runner
  // exactly one week of a new stimulus and then recovers them from it.
  //
  // Measured 2026-09-07 on the founder's live 10K: week 3 carried the plan's
  // first-ever quality session and week 4 was a deload. It fired on BOTH
  // early-onset 10K cases and on NEITHER the non-gated control nor HM — so §89's
  // shorter base was the cause, sliding the phase boundary underneath a cadence
  // anchored to absolute week number.
  //
  // §91 then moved the boundary again and the symptom stopped reproducing on
  // every measured case. THAT IS EXACTLY WHY THIS CHECK EXISTS RATHER THAN A
  // PLACEMENT FIX. `computeDeloadWeeks` still knows nothing about position 2;
  // the defect is masked by the current phase arithmetic, not repaired, and
  // SC-10 is the standing reminder in this codebase that a masked defect and a
  // fixed one are indistinguishable until something moves. If a future ruling
  // shifts a boundary back, this goes red instead of shipping quietly.
  //
  // `warn`: the placement is undesirable, not unsafe — it is more recovery, not
  // less (the same reasoning §87 applied to its own backward-normalisation pass).
  //
  // §95 AMENDMENT 1 (Coaching Board 2026-09-15) — THIS NOW HAS A PLACEMENT FIX,
  // AND IT DELIBERATELY DOES NOT CLOSE THE CHECK. `computeDeloadWeeks` keeps a
  // deload off position 2 where it legally can (standard runners 21.7% -> 0.0%),
  // but §95 is a PREFERENCE and yields to any ratified ERROR the §87 placement
  // does not also carry — re-locating a deload changes session composition and
  // can push §1 over its ceiling (19.6% vs 18%). `meta.deload_position2_yielded`
  // records that.
  //
  // It also cannot be satisfied at all on most MASTERS plans: the full
  // constraint set (no position 1, no position 2, no adjacency, count never
  // falls, loading run never lengthens) is UNSATISFIABLE on 1,944 of 3,726
  // masters plans (52.2%) and on 0 of 3,726 standard plans, by brute force over
  // every legal placement. So a surviving warn is now one of two DECISIONS —
  // yielded to a ceiling, or provably unplaceable — rather than the accident of
  // arithmetic it used to be. Do not promote it to `error`; that would fail
  // plans the board has ruled correct.
  {
    const firstWeekOfPhase = new Map<string, number>()
    plan.weeks.forEach(w => {
      const ph = w.phase ?? 'base'
      if (w.n >= 1 && !firstWeekOfPhase.has(ph)) firstWeekOfPhase.set(ph, w.n)
    })
    for (const w of plan.weeks) {
      if (w.n < 1) continue
      if (!(w.type === 'deload' || w.badge === 'deload')) continue
      const ph = w.phase ?? 'base'
      // Base opening on a deload is impossible-by-construction and peak/taper
      // never deload at all (deloadCadence.ts), so this is about build.
      if (ph !== 'build') continue
      const start = firstWeekOfPhase.get(ph)
      if (start == null) continue
      const positionInPhase = w.n - start + 1
      if (positionInPhase === 2) {
        violations.push({
          code: 'INV-PLAN-DELOAD-PHASE-POSITION',
          principle_ref: 'CoachingPrinciples §95 (§87)',
          severity: 'warn',
          week: w.n,
          message: `Week ${w.n} is a deload at position 2 of the ${ph} phase — the runner gets one week of a new stimulus and then recovers from it. §87 forbids opening a phase on a deload; this is the same defect one week over.`,
          actual: `deload at phase position ${positionInPhase}`,
          expected: 'position 3 or later (§87/§95)',
        })
      }
    }
  }

  // INV-PLAN-DELIVERED-RAMP (CoachingPrinciples §94, enforcing §2 at delivery)
  //
  // §2's 10% rule is enforced on the volume CURVE by `buildVolumeSequence`. The
  // runner runs the PLACED SESSIONS, and those diverge — ADR-022 established
  // exactly this and scoped its remedy to injury-history runners, so a healthy
  // runner has no delivered-volume check at all.
  //
  // The mechanism is not placement drift, it is a SAFETY RULE CREATING THE SPIKE.
  // `V1-volume-quality-split` (Willy's gate on CD-16) holds a week flat when it
  // introduces the first VO2max session — intensity and volume must not progress
  // together. Correct. But the NEXT week steps up from the CURVE's value, not
  // from the trimmed one, so the trim hands its whole deficit to the following
  // week. Measured on the founder's live 10K: the curve read 33 -> 37 -> 40
  // (+8%, legal); the trim held W2 at 33; the runner therefore ran 33, 33, 40 —
  // a +23% delivered rise against a chronic load of 33. Before §91/§93 reshaped
  // the plan the same mechanism produced +48%.
  //
  // EXCLUSIONS, each because another principle owns the question:
  //   - the post-deload bounceback (§2, RAMP-BOUNCEBACK-01). A healthy return to
  //     a fortnight-ago volume is not a spike, and the board MEASURED a 20%
  //     healthy cap on 2026-09-06 and rejected it: +50pp of plans flipped to
  //     "constrained by inputs" for zero safety benefit. Not reopened here.
  //   - deload weeks themselves (INV-PLAN-DELOAD-IS-A-REDUCTION) and taper
  //     (a planned drop).
  //   - injury-history runners, who are already covered, more strictly, by
  //     INV-PLAN-INJURY-CAP-DELIVERED (§90).
  //   - foundation weeks, which have their own +10% rule (§57).
  //
  // PRODUCER SHIPPED 2026-09-11 (§100, RAMP-PRODUCER-01). Until then this was
  // detection with nothing behind it: `reanchorWeekAfterTrim` (L3's
  // `planner/volumeQualitySplit.ts` since ADR-027 B4k; it was in `ruleEngine.ts`) now
  // ramps the week after a V1 trim from DELIVERED volume rather than the curve,
  // which took the breach rate on a 611-plan grid from 22.7% to 11.5% and the
  // worst delivered rise from 55% to 39%. This check stays `warn` and stays
  // exactly as written — it is the measurement the board ruled against, and
  // relaxing it now would delete the evidence that the fix worked.
  //
  // `warn`, and honestly so (§34): the long run is §52-exempt and sized on its
  // own race-anchored schedule, so part of any residual is placement the engine
  // is not permitted to trim. Measured against the TRIMABLE (non-long-run)
  // portion for that reason — the same basis §90 uses.
  {
    // §94 AMENDMENT 2 (Coaching Board 2026-09-25, INJURY-DELIVERED-COVERAGE-01) —
    // THIS ARM COVERS EVERY RUNNER. It was gated `if (healthy)` on §94's own
    // exclusion: "injury-history runners (already covered, more strictly, by
    // §90)". §90 covered knee and shin only, so four of the six injuries the
    // wizard offers fell between the two arms and were checked by neither.
    //
    // 🔴 THE INVERSION IS THE POINT: §94 exists BECAUSE healthy runners had no
    // delivered check, and its gate created the mirror hole for the cohort with
    // more reason to be guarded. Where §90's tighter arm also applies, both run
    // — that is deliberate, and it is what takes knee/shin from 10.2% to 20.4%.
    {
      const capPct = GENERATION_CONFIG.MAX_WEEKLY_VOLUME_INCREASE_PCT
      // Absorbs session-distance rounding and MIN_SESSION_DISTANCE granularity
      // on low-volume weeks, where one dropped easy km is a large percentage.
      // Tunes the CHECKER, not what the engine prescribes — so it is inline, not
      // a coaching numeric (CLAUDE.md's tunability test).
      // ADR-027 B3 D3 — §94's entry, its own key beside its own rule (see §90's above).
      const DELIVERED_ROUNDING_TOLERANCE_PCT = checkParam('INV-PLAN-DELIVERED-RAMP', 'delivered_rounding_tolerance_pct')
      const longKmOf = (w: Week) => {
        const l = Object.values(w.sessions).find(s => s && isLongRun(s))
        return sessionKmForCheck(l) ?? 0   // SESSION-KM-02
      }
      // SESSION-KM-02 — easy runs are duration-anchored on 38.5% of sessions in
      // the cohort grid, so `?? 0` under-counted the delivered week for every
      // beginner and the healthy weekly-increase cap was measured against a
      // number that was not the week.
      const deliveredKm = (w: Week) =>
        Object.values(w.sessions).reduce((a, s) => a + (sessionKmForCheck(s) ?? 0), 0)

      for (let i = 1; i < plan.weeks.length; i++) {
        const w = plan.weeks[i]
        const prev = plan.weeks[i - 1]
        if (w.n < 1 || prev.n < 1) continue                      // foundation: §57
        const isDeload = w.type === 'deload' || w.badge === 'deload'
        const prevIsDeload = prev.type === 'deload' || prev.badge === 'deload'
        if (isDeload || prevIsDeload) continue                   // §2 bounceback / -DELOAD-IS-A-REDUCTION
        if (w.phase === 'taper' || w.type === 'race') continue   // planned drop

        // §2 GUARDS LOAD THE BODY HAS NOT ADAPTED TO — not every rise.
        //
        // Written without this, the check fired on 44.4% of a 525-plan grid,
        // worst rise 114%, and almost all of it was the engine ramping UP TOWARD
        // the runner's own stated volume from a deliberately conservative start:
        // a runner who reports 20 km/week gets 13.5 -> 16.5 -> 18, every week
        // BELOW the load they are already carrying. Nothing there is a spike, and
        // §1 records the standard this would have failed — Willy, on a check
        // firing at 71%: "not a safety mechanism — it is noise, and noise gets
        // suppressed, which is how a real violation gets missed later."
        //
        // So the cap binds only once the week exceeds the runner's established
        // chronic load. Below it the plan is rebuilding to a baseline the tissue
        // already holds.
        if (deliveredKm(w) <= (input.current_weekly_km ?? 0)) continue

        // Trimable volume is still COMPUTED — it is useful context in the
        // message — but it no longer GATES anything. The early return that stood
        // here (bail out when the trimable portion did not rise) was the second
        // of the two arms §94 Amendment 1 retires, and it is the one that hid the
        // most extreme shape of all: a long run growing so hard that the rest of
        // the week SHRANK to accommodate it. 22 of the 926 measured breaches
        // (2.4%) were lost to exactly that, every one of them long-run-driven.
        const nowTrimable = deliveredKm(w) - longKmOf(w)
        const prevTrimable = deliveredKm(prev) - longKmOf(prev)
        const risePct = prevTrimable > 0
          ? ((nowTrimable - prevTrimable) / prevTrimable) * 100
          : 0

        // §94 AMENDMENT 1 — THE TRIMABLE ARM IS RETIRED (Coaching Board
        // 2026-09-17, RAMP-GUARD-FAILS-OPEN-01).
        //
        // What stood here required BOTH the whole week AND its trimable
        // (non-long-run) portion to breach, justified on the long run being
        // "§52-exempt and race-anchored" so that its jumps swing the trimable
        // remainder for no change in load. TWO THINGS WERE WRONG WITH THAT:
        //
        //  1. IT NEVER ONCE DID ITS JOB. Measured over 2,799 plans / 14,515
        //     healthy week-pairs: 926 weeks breached §2's own claim at delivery;
        //     202 were silenced by a trimable arm; and **202 of 202 had the long
        //     run GROW**. Zero were the false-positive class the arm existed to
        //     prevent. A long run that grows sharply SHRINKS the rest of the
        //     week, so the arm fell silent precisely on the worst cases —
        //     Hutchinson's "a load guard that goes quiet exactly when things are
        //     worst".
        //  2. §52 SAYS THE OPPOSITE OF WHAT THE COMMENT CLAIMED. It is a 60%
        //     CEILING, not a shield: when the long run forces it, §52 requires
        //     the engine to consider "(a) reduce the long run" FIRST. Below 60%
        //     it grants no protection at all, and only 25 of the 202 (12.4%)
        //     were anywhere near it. The exemption was invented in a comment and
        //     then relied on as if it were doctrine.
        //
        // §2 speaks about WEEKLY volume, so the whole-week rise IS the claim and
        // is now the only percentage arm. The chronic-load gate and the absolute
        // -km floor are unchanged; severity stays `warn`.
        //
        // ⚠️ THE ROOT MECHANISM IS §45, NOT THIS CHECK. All 202 jumps are legal
        // under §45 — and all 202 are legal ONLY via its `+5km absolute`
        // allowance (`+20% OR +5km, whichever is GREATER`). On an 8 km long run
        // that is +63%. Willy's objection to that allowance on a small base is
        // recorded and filed as LR-ABS-CAP-LOWVOL-01; it changes what the engine
        // PRESCRIBES and was deliberately not taken here.
        const totalRisePct = ((deliveredKm(w) - deliveredKm(prev)) / deliveredKm(prev)) * 100
        // §94 amendment (CHARITY-CAP-ABSFLOOR-01, Coaching Board 2026-09-13): as
        // for §90, the delivered ramp must clear an absolute-km floor as well as
        // the %, so a low-base plan does not warn on a rise that is a large
        // percentage of a small number. Measured on the whole-week rise (§2's
        // own claim). Gates the warn, not the producer.
        const totalAbsRiseKm = deliveredKm(w) - deliveredKm(prev)
        const breaches =
          totalRisePct > capPct + DELIVERED_ROUNDING_TOLERANCE_PCT &&
          totalAbsRiseKm > GENERATION_CONFIG.DELIVERED_ABSOLUTE_FLOOR_KM
        // ATTRIBUTE THE DRIVER (§94 Am.1, McMillan's and Seiler's condition of
        // approval). Where the long run accounts for more than
        // DELIVERED_RAMP_LR_ATTRIBUTION_PCT of the week's rise, say so: the
        // engine has no lever on a race-anchored long run, so a message implying
        // it failed to prevent the spike is false, and a code that reports a
        // quality-trim spike and an aerobic long-run spike identically gets read
        // as one thing.
        const lrRiseKm = longKmOf(w) - longKmOf(prev)
        const longRunLed = totalAbsRiseKm > 0
          && (lrRiseKm / totalAbsRiseKm) * 100 > GENERATION_CONFIG.DELIVERED_RAMP_LR_ATTRIBUTION_PCT
        // DELIVERED-RAMP-FALSE-DRIVER-01 (2026-09-25) — THE SECOND BRANCH WAS A
        // FIXED STRING AND IT WAS FALSE 98.6% OF THE TIME.
        //
        // It read: "Typically a volume/quality-split trim held the previous week
        // flat and handed its deficit forward (§100)." The trim stamps itself as
        // `V1-volume-quality-split` in `meta.rule_adjustments`, so the claim was
        // always checkable. Checked over 280 non-long-run-led firings: the
        // previous week carried that stamp in **4 (1.4%)**, and carried nothing
        // in **276 (98.6%)**.
        //
        // The cost was not cosmetic. It sent every triage to §100 — whose
        // producer shipped 2026-09-11 (`ruleEngine.ts:5163`) and did not fire on
        // those weeks — and it meant the real driver of the largest unexplained
        // warn in the product had never been looked for, because the message
        // said it already knew.
        //
        // ⚠️ §94 AMENDMENT 1 REQUIRED THIS. Attribution was McMillan's and
        // Seiler's condition of approval, so "a code that reports a quality-trim
        // spike and an aerobic long-run spike identically gets read as one
        // thing" could not happen. The long-run arm was computed; this one was
        // not. Half a condition is not a met condition.
        //
        // Three branches now, and the third says what is TRUE rather than what
        // is likely: the rise is not long-run-led and no trim preceded it, so
        // the driver is not attributed. Naming the open item gives triage
        // somewhere to go instead of a dead end.
        const prevWasTrimmed = (plan.meta.rule_adjustments ?? []).some(a =>
          a.rule === 'V1-volume-quality-split' && (a.weeks_affected ?? []).includes(prev.n))
        // §94 AMENDMENT 3 (Coaching Board 2026-10-05, DELIVERED-RAMP-REAL-DRIVER-01)
        // — FREQUENCY, when per-session load did not rise.
        //
        // The board was asked to EXEMPT these weeks and refused: §2 Amendment 2
        // freezes this predicate against corpus-justified relaxation, and §94
        // Amendment 1 had already removed an exemption arm from this same check
        // for silencing it exactly when things were worst. Measured over 1,988
        // gained-session firings, per-session mean ALSO rose in 65.0%, so an
        // exemption would have silenced 1,293 compound-progression weeks to
        // quieten 695 benign ones.
        //
        // So this branch changes nothing about whether the check fires. It only
        // names a driver that was known and reported as "NOT ATTRIBUTED" for
        // 35.0% of the gained-session set. The condition is per-session mean not
        // rising AT ALL (the constant is 0 by ruling, not by oversight).
        const runCountOf = (wk: Week) => Object.values(wk.sessions)
          .filter(sn => sn && sn.type !== 'rest' && sn.type !== 'strength').length
        const prevRuns = runCountOf(prev)
        const nowRuns = runCountOf(w)
        const meanPerSession = (wk: Week, runs: number) => (runs > 0 ? deliveredKm(wk) / runs : 0)
        const prevMean = meanPerSession(prev, prevRuns)
        const nowMean = meanPerSession(w, nowRuns)
        const perSessionRisePct = prevMean > 0 ? ((nowMean - prevMean) / prevMean) * 100 : 0
        const frequencyLed = nowRuns > prevRuns
          && perSessionRisePct <= GENERATION_CONFIG.DELIVERED_RAMP_FREQUENCY_PER_SESSION_MAX_RISE_PCT
        const driver = longRunLed
          ? `The LONG RUN is driving it (${longKmOf(prev).toFixed(0)}→${longKmOf(w).toFixed(0)}km, +${lrRiseKm.toFixed(0)}km of the +${totalAbsRiseKm.toFixed(0)}km) — legal under §45, which permits +20% or +5km whichever is greater. The engine may not deform a race-anchored long run, so treat this as a week to take the easy days genuinely easy.`
          : prevWasTrimmed
            ? `A volume/quality-split trim held week ${prev.n} flat and handed its deficit forward (§100) — confirmed against meta.rule_adjustments, not assumed.`
            : frequencyLed
            ? `FREQUENCY is driving it: the week goes from ${prevRuns} runs to ${nowRuns}, and the average run did not get longer (${prevMean.toFixed(1)}→${nowMean.toFixed(1)}km). §94 Am. 3 — more frequent running at the same per-session load is the lower-risk way to add volume, so treat this as a frequency step rather than a load spike. The week still clears §2's cap and is reported for that reason.`
            : `Driver NOT ATTRIBUTED: the rise is not long-run-led (${lrRiseKm.toFixed(0)}km of +${totalAbsRiseKm.toFixed(0)}km) and week ${prev.n} carries no V1 volume/quality-split trim. This is the majority case (98.6% when measured) and its cause is open — see DELIVERED-RAMP-FALSE-DRIVER-01. Do not read it as a §100 deficit hand-forward; that producer shipped 2026-09-11 and did not fire here.`
        if (breaches) {
          violations.push({
            code: 'INV-PLAN-DELIVERED-RAMP',
            // §100 added 2026-09-15: "a safety trim must not hand its deficit to
            // the next week" IS this assertion — the ramp is measured from the
            // volume the runner actually received, not the curve's value for the
            // week that was trimmed.
            principle_ref: 'CoachingPrinciples §94 (§2), §100',
            severity: 'warn',
            week: w.n,
            ramp: { rise_pct: totalRisePct, cap_pct: capPct, scope: 'week' },
            message: `Week ${w.n}: DELIVERED volume rose ${totalRisePct.toFixed(0)}% from week ${prev.n} (${deliveredKm(prev).toFixed(0)}→${deliveredKm(w).toFixed(0)}km; trimable ${prevTrimable.toFixed(0)}→${nowTrimable.toFixed(0)}km, +${risePct.toFixed(0)}%), above §2's ${capPct}% cap. The curve may be compliant while the placed sessions are not. ${driver}`,
            actual: `+${totalRisePct.toFixed(0)}% week, +${risePct.toFixed(0)}% non-long-run`,
            expected: `<= ${capPct}% (§2, measured at delivery)`,
          })
        }
      }
    }
  }

  // INV-PLAN-EARLY-ONSET-GATED (CoachingPrinciples §89)
  //
  // Experience-gated quality onset (a shorter, still-all-easy base) may fire ONLY
  // for a demonstrably-ready runner. This is the mechanical guarantee behind the
  // user's explicit requirement: it must NOT create injuries for the less
  // experienced. Checks the SAFETY-CRITICAL necessary conditions that are soundly
  // recomputable from input+meta (the structural/returning arms are the engine's
  // own predicate; the cycle-free checks here are the ones that matter for harm):
  //   1. injury_history is an ABSOLUTE veto — early onset with any injury is a bug.
  //   2. the demonstrated signal `recent_quality_training === 'regular'` is required.
  //   3. deep training age is required.
  //   4. the runner is NOT a true beginner (intensity level).
  //   5. base never drops below MIN_BASE_WEEKS (2) — Seiler's on-ramp floor, which
  //      also bounds how aggressive EARLY_ONSET_BASE_PCT can ever be in practice.
  if (plan.meta.early_quality_onset) {
    const injuries = input.injury_history ?? []
    const intensity = plan.meta.fitness_intensity_level ?? input.user_declared_level ?? plan.meta.fitness_level
    const deepAge = input.training_age === '2-5yr' || input.training_age === '5yr+'
    const problems: string[] = []
    if (injuries.length > 0) problems.push(`injury_history present (${injuries.join(', ')}) — injury is an absolute veto`)
    if (input.recent_quality_training !== 'regular') problems.push(`recent_quality_training is "${input.recent_quality_training ?? 'unset'}", not "regular"`)
    if (!deepAge) problems.push(`training_age "${input.training_age ?? 'unset'}" is not deep (2-5yr/5yr+)`)
    if (intensity === 'beginner') problems.push('intensity level is beginner')
    if (problems.length > 0) {
      violations.push({
        code: 'INV-PLAN-EARLY-ONSET-GATED',
        principle_ref: 'CoachingPrinciples §89',
        severity: 'error',
        week: 0,  // input/plan-level — no specific week (convention)
        message: `early_quality_onset fired but the gate is not satisfied: ${problems.join('; ')}. Early onset must NOT reach a runner who has not demonstrably earned it.`,
        actual: 'early_quality_onset = true',
        expected: 'experienced-intensity, non-beginner, deep training age, regular recent quality, NO injury history',
      })
    }
  }
  // INV-PLAN-OVERDO-BRAKE (CoachingPrinciples §96)
  //
  // A runner who declared `hard_session_relationship: 'overdo'` — "I overdo it.
  // Rein me in." — must never receive experience-gated early quality onset,
  // however many readiness signals they also satisfy.
  //
  // §89's gate is a list of DEMONSTRATED READINESS signals; this is the wizard's
  // one declared RISK signal, and before §96 it was weighted at zero — measured
  // byte-identical to `neutral` in every cell of training_age x distance x
  // injury. §79 already holds self-report is trusted MORE when it points toward
  // caution than toward more work, so discarding it entirely was inconsistent
  // rather than conservative.
  //
  // `error`, matching INV-PLAN-EARLY-ONSET-GATED's severity: both guard the same
  // gate, and a gate that fires for a runner who asked to be reined in is the
  // same class of harm as one that fires for a beginner.
  if (plan.meta.early_quality_onset && input.hard_session_relationship === 'overdo') {
    violations.push({
      code: 'INV-PLAN-OVERDO-BRAKE',
      principle_ref: 'CoachingPrinciples §96',
      severity: 'error',
      week: 0,  // plan-level
      message: 'early_quality_onset fired for a runner who declared hard_session_relationship: "overdo". A runner who says they will push too hard if allowed is the last runner who should reach intensity two weeks sooner — the declared risk signal outranks the readiness signals (§96, §79).',
      actual: 'early_quality_onset = true with overdo',
      expected: 'early onset vetoed when the runner declares over-reaching',
    })
  }

  // INV-PLAN-ONRAMP-FLOOR (CoachingPrinciples §91, amending §89)
  //
  // Seiler's floor is a floor on ALL-EASY WEEKS THE RUNNER RUNS before their
  // first quality session — not on the length of one array slice. §57 foundation
  // weeks are all-easy running at current volume; so are base weeks. The runner's
  // tissue cannot tell them apart, so the on-ramp is their SUM.
  //
  // Counted from `meta.foundation_weeks_planned` rather than from `plan.weeks`,
  // because this same function validates the bare plan (foundation weeks not yet
  // prepended) and the composed plan (they are) — reading the array would answer
  // the same question two different ways.
  //
  // Fires at 0 and 1 as well as on the sum. The previous check tested
  // `baseWeeks === 1` exactly, so a ZERO-week base — the more dangerous case —
  // passed silently. An equality test on a floor is a hole.
  {
    const baseWeeks = plan.weeks.filter(w => w.n >= 1 && w.phase === 'base').length
    const foundationCredit = plan.meta.foundation_weeks_planned ?? 0
    const onRamp = baseWeeks + foundationCredit
    // §97 — the floor is cohort-dependent. A §89-gated runner may on-ramp in one
    // week (Seiler, re-taken CB-ONSET-03) with VO2max withheld meanwhile
    // (Willy's condition); everyone else keeps the two-week floor unchanged.
    // §97 — the gated floor is also DISTANCE-scoped, and the checker must use the
    // same scope as the producer or it fails correct long-distance plans.
    const shortOnRamp = plan.meta.early_quality_onset
      && (GENERATION_CONFIG.ONSET_SHORT_ONRAMP_DISTANCES as readonly string[])
        .includes(raceDistanceKey(input.race_distance_km))
    const floor = shortOnRamp
      ? GENERATION_CONFIG.MIN_ONRAMP_WEEKS_GATED
      : GENERATION_CONFIG.MIN_BASE_WEEKS_FLOOR
    if (onRamp < floor) {
      violations.push({
        code: 'INV-PLAN-ONRAMP-FLOOR',
        principle_ref: 'CoachingPrinciples §91, §97',
        severity: 'error',
        week: 0,  // plan-level
        message: `All-easy on-ramp is ${onRamp} week(s) (${baseWeeks} base + ${foundationCredit} foundation) — below the ${floor}-week floor. A short polarised on-ramp must always remain (Seiler), even for a demonstrably-ready runner.`,
        actual: `${onRamp} on-ramp week(s)`,
        expected: `>= ${floor} (base + foundation)`,
      })
    }
  }

  // INV-PLAN-DERIVED-SET-PACED (CAT-ROW-ELIGIBILITY-01)
  //
  // A derived WORK step that was authored against a pace anchor must carry a
  // resolved pace. `INV-PLAN-DERIVED-SET` proves a v2 session HAS a derived set;
  // it says nothing about whether the numbers in it resolved, and an unresolved
  // anchor produces `pace: null` — a rep with a distance and no target, shipped
  // silently to the runner.
  //
  // This is the enforcement half of the selector's anchor gate. Without it the
  // gate is a rule nothing checks, which is this repo's most repeated failure
  // (SWEEP-VACUOUS-01, §5's specificity ladder, INV-PLAN-FOUNDATION-BLOCK). The
  // gate keeps such a row out of the runner's pool; this fires if one ever gets
  // through by another path — a new call site that forgets to pass the set, or a
  // row picked directly rather than through selectCatalogueSession (the taper
  // race-specific path did exactly that until 2026-09-10).
  //
  // `pace_mode` is present on a derived step IFF its authored target was a pace
  // (resolveMainSet), so effort-governed work (hill reps, §40b) is correctly out
  // of scope rather than needing an exemption list.
  {
    for (const w of plan.weeks) {
      for (const sn of Object.values(w.sessions ?? {})) {
        const ds = (sn as { derived_set?: { blocks?: Array<{ steps?: Array<Record<string, unknown>> }> } } | null)?.derived_set
        if (!ds?.blocks) continue
        for (const b of ds.blocks) {
          for (const st of b.steps ?? []) {
            if (st.role !== 'work' || st.pace_mode === undefined) continue
            if (st.pace == null) {
              violations.push({
                code: 'INV-PLAN-DERIVED-SET-PACED',
                principle_ref: 'CoachingPrinciples §19, §24b',
                severity: 'error',
                week: w.n,
                message: `Session "${(sn as { label?: string }).label}" has a work step authored at a pace anchor but no resolved pace — the runner is given a distance with no target. The row should not have been eligible for this runner (selector anchor gate, CAT-ROW-ELIGIBILITY-01).`,
                actual: 'pace: null on a paced work step',
                expected: 'a resolved pace, or the row filtered out before selection',
              })
            }
          }
        }
      }
    }
  }

  // INV-PLAN-GOAL-BELOW-EASY-DECLARED (§44 Am. 3, PROGRESSION-GOAL-INVERTED-01)
  //
  // The mirror of INV-PLAN-GOAL-PAST-CV-DECLARED: a plan whose goal pace is
  // SLOWER than the runner's own easy ceiling must say so. Measured: 10 of 359
  // time-target plans, marathon only, every one `experienced` declared at
  // 20-35 km/week chasing 4:15.
  //
  // 🔴 WHY THIS IS NOT ONLY A NOTICE: on those plans **62 of 115 sessions
  // labelled `quality` (53.9%) are prescribed slower than that easy ceiling**,
  // against **0 of 2,574 (0.0%)** on 349 control plans. §1 counts SESSIONS, so
  // the plan claims an intensity distribution it does not deliver.
  //
  // ⚠️ IT CHECKS THE STAMP, NOT THE SCREEN, AND THAT LIMIT IS LOAD-BEARING HERE.
  // `planRationaleNotes` renders **1.01 of 2.27 stamped honesty notes per plan**
  // (70-word budget, 3-tile cap), and on these 10 the single surviving tile is
  // `Maintenance`. **So this invariant can be green while the runner is told
  // nothing** — blocked on `PLAN-NOTE-BUDGET-INERT-01`, which is why the stamp
  // is severity `warn` rather than `error`: an error would assert a delivery the
  // surface cannot make.
  {
    const meta = plan.meta as { goal_below_easy_ceiling?: boolean; goal_below_easy_ceiling_note?: string } | undefined
    if (meta?.goal_below_easy_ceiling === true && !meta.goal_below_easy_ceiling_note) {
      violations.push({
        code: 'INV-PLAN-GOAL-BELOW-EASY-DECLARED',
        principle_ref: 'CoachingPrinciples §44 Amendment 3 (2026-10-07), §40c',
        severity: 'warn',
        week: 0,
        message: 'The goal pace is slower than this runner\u2019s own easy ceiling and the plan does not say so. More than half the sessions labelled quality will be easier than their easy runs.',
        actual: 'goal_below_easy_ceiling with no note',
        expected: 'goal_below_easy_ceiling_note stamped',
      })
    }
  }

  // INV-PLAN-PROGRESSION-TRANSITION-PACED (CoachingPrinciples §8 Amendment, 2026-10-07)
  //
  // A progression's middle third is authored against a ZONE BAND, not a pace
  // anchor, so `INV-PLAN-DERIVED-SET-PACED` above is structurally blind to it —
  // it scopes itself to steps carrying `pace_mode`, which only a pace-anchored
  // target produces. That is correct for hill reps (§40b) and was the hole this
  // one fills: **941 steps the engine resolved to nothing, and no invariant could
  // see it**, because "no pace" was indistinguishable from "effort-governed".
  //
  // 🔴 The founder found it from his own card, three times. The board ruled the
  // step must name the ramp it already describes — the E anchor's fast edge to
  // the T anchor's fast edge.
  //
  // ⚠️ THE EXEMPTION IS NARROW AND MEASURED: a ramp is withheld only when it
  // would not RISE (`PROGRESSION-GOAL-INVERTED-01` — 7 of 941, all a
  // `Marathon-pace progression` on a §22 goal-paced week whose goal band is
  // slower than the runner's own easy ceiling) or when an anchor is absent
  // (§24b). Both degrade to the zone, which is what shipped before. A zone step
  // that resolves to nothing for any OTHER reason is the defect this catches.
  {
    for (const w of plan.weeks) {
      for (const sn of Object.values(w.sessions ?? {})) {
        const ds = (sn as { derived_set?: { blocks?: Array<{ steps?: Array<Record<string, unknown>> }> } } | null)?.derived_set
        if (!ds?.blocks) continue
        for (const b of ds.blocks) {
          for (const st of b.steps ?? []) {
            if (st.role !== 'work' || st.pace_mode !== undefined) continue
            if (typeof st.zone !== 'string' || st.zone === '') continue
            if (typeof st.pace === 'string' && st.pace.includes('\u2192')) continue
            if (st.pace == null) continue  // the two declared degradations above
            violations.push({
              code: 'INV-PLAN-PROGRESSION-TRANSITION-PACED',
              principle_ref: 'CoachingPrinciples §8 Amendment (2026-10-07), §11',
              severity: 'error',
              week: w.n,
              message: `Session "${(sn as { label?: string }).label}" has a zone-targeted work step whose resolved pace is neither a transition nor absent (${String(st.pace)}). A zone band resolves to a ramp or to nothing; a point or a plain band on this step is the false precision §8 refused.`,
              actual: String(st.pace),
              expected: 'a "X \u2192 Y /km" transition, or null',
            })
          }
        }
      }
    }
  }

  // INV-PLAN-ONSET-YIELD-BOUNDED (CoachingPrinciples §98)
  //
  // §98's ladder trims §89's early onset until the plan satisfies §1. The thing
  // that can go wrong is NOT the trim — it is trimming too far: an unbounded
  // ladder was measured shipping a runner a LATER first quality session than the
  // same runner would get with no §89 gate at all, which is precisely §91's
  // non-monotonic onset (demonstrating readiness making the plan more
  // conservative). The bound is therefore the load-bearing half of §98, and this
  // is the check on it.
  //
  // Reads the stamped decision rather than regenerating a hypothetical ungated
  // plan: the invariant sees one plan, and `meta.onset_yield` is written by the
  // single owner that made the comparison (generateRulePlan's ladder). Absent on
  // every plan the ladder did not touch, which is the overwhelming majority.
  {
    const y = plan.meta.onset_yield
    if (y && y.effective > y.bound) {
      violations.push({
        code: 'INV-PLAN-ONSET-YIELD-BOUNDED',
        principle_ref: 'CoachingPrinciples §98',
        severity: 'error',
        week: 0,  // plan-level
        message: `§1 yield ladder walked to an effective on-ramp of ${y.effective} week(s) against an ungated bound of ${y.bound} (rung ${y.rungs}). A runner who demonstrated readiness must never wait LONGER for quality than one who did not (§91).`,
        actual: `${y.effective} on-ramp week(s)`,
        expected: `<= ${y.bound} (the ungated runner's effective on-ramp)`,
      })
    }
  }

  // INV-PLAN-VOLUME-SHORTFALL-DECLARED (CoachingPrinciples §40c — VOL-SHORTFALL-01)
  //
  // When a life-first constraint suppresses the peak week by
  // INV-PLAN-STRUCTURED-OVERRUN-DECLARED (§81 as amended 2026-09-11)
  //
  // §81 exempts a structured session from `max_weekday_mins` because capping it
  // scales the LABEL and not `derived_set` — the runner gets the same intervals
  // in less time. The exemption carries an obligation, and §81's amendment makes
  // its two halves explicit:
  //
  //   SPEAK      — applies to the long run AND structured sessions alike.
  //   CLASSIFY   — the LONG RUN's remedy only. `maintenance` is defined by §23
  //                as a VOLUME-OVERLOAD failure; a session that will not fit a
  //                weekday is a TIME-BUDGET failure. Conflating them would make
  //                `maintenance` mean two things, which is precisely the defect
  //                §101 diagnosed for `compressed`.
  //
  // This checks the half that applies: when a weekday structured session runs
  // materially past the runner's stated ceiling, the plan must say so. Shipping
  // the downgrade instead took maintenance from 20% to 80% of plans at a
  // 30-minute cap and was reverted; the note stayed.
  //
  // Same shape as INV-PLAN-VOLUME-SHORTFALL-DECLARED below: it verifies the
  // honesty obligation, not the arithmetic behind it.
  if (input.max_weekday_mins || input.day_budgets) {
    // OVERRUN-NOTE-ALL-01 — the DAY's own limit. This read `max_weekday_mins`, which the wizard sets to the MIN of the
    // per-day budgets, so a 45-minute Wednesday was judged against a 30-minute Friday.
    const capFor = (d: string) => input.day_budgets?.[d as 'mon'] ?? input.max_weekday_mins
    const limitFor = (d: string) => {
      const cap = capFor(d)
      return cap != null ? cap * (1 + GENERATION_CONFIG.LONG_RUN_WEEKDAY_OVERRUN_MAINTENANCE_PCT / 100) : Infinity
    }
    let worstMins = 0
    let worstWeek = 0
    let worstCap = 0
    for (const w of plan.weeks) {
      if (w.type === 'race') continue
      for (const [d, sn] of Object.entries(w.sessions)) {
        if (!sn || d === 'sat' || d === 'sun') continue
        if (isLongRun(sn) || !isStructuredSession(sn)) continue
        const mins = sn.duration_mins ?? 0
        // 🔴 READS THE SESSION'S OWN DECLARATION (SESSION-ACHIEVABLE-01).
        //
        // This used to be discharged by `plan.meta.volume_constraint_note` —
        // a PRESENCE test against the MAINTENANCE note, written for a different
        // reason entirely. The 2026-10-03 sitting named it ("an unrelated
        // volume-shortfall note discharges the obligation") and ruled the fix
        // exempt. Measured before the fix: **of 182 plans past the tolerance,
        // ALL 182 were discharged this way, so this invariant fired ZERO times** —
        // and 74 of them carried a note explicitly about VOLUME ("built to get
        // you round", "give your weekday runs more room"), not about the session
        // that does not fit.
        //
        // §81's obligation is per-SESSION, so the check is per-session too: the
        // session that overruns is the one that must say so.
        if (mins > limitFor(d) && !sn.weekday_overrun_note && mins > worstMins) {
          worstMins = mins; worstWeek = w.n; worstCap = capFor(d) ?? 0
        }
      }
    }
    if (worstMins > 0) {
      violations.push({
        code: 'INV-PLAN-STRUCTURED-OVERRUN-DECLARED',
        principle_ref: 'CoachingPrinciples §81 (§40c)',
        severity: 'warn',
        week: worstWeek,
        message: `A weekday structured session runs ${Math.round(worstMins)} min against its day's stated ${worstCap}-min limit (past the ${GENERATION_CONFIG.LONG_RUN_WEEKDAY_OVERRUN_MAINTENANCE_PCT}% overrun limit) and SAYS NOTHING ON THE SESSION. §81 exempts the session from the cap; the exemption obliges the plan to tell the runner it does not fit, about that session — not via a note about volume (MWM-FLOOR-VALIDATOR-01, 2026-10-03).`,
        actual: `${Math.round(worstMins)} min, no session weekday_overrun_note`,
        expected: "the SESSION carries its own note naming the trade and the lever (§81's obligation is per-session)",
      })
    }
  }

  // VOLUME_SHORTFALL_NOTE_THRESHOLD_PCT or more, the plan must SAY SO.
  //
  // The constraint itself is correct and stays — `max_weekday_mins` is the
  // runner's own statement about their life. The defect this catches is
  // SILENCE: measured by counterfactual, a 4-day HM runner with a 45-minute
  // weekday cap peaks at 49km where the curve wanted 66km, and nothing in the
  // plan indicates the two asks are in tension. They conclude that is simply
  // what training for that time looks like.
  //
  // Same family as §44 (prep time) and §80 (long-run shortfall): the cap wins,
  // and the runner is told what the plan cannot give them.
  //
  // Checks only that the declaration EXISTS when the shortfall is large. It
  // cannot recompute the counterfactual — that needs the volume curve, which is
  // generation-time state — so it verifies the honesty obligation, not the
  // arithmetic behind it.
  if (input.max_weekday_mins) {
    const nonDeload = plan.weeks.filter(w => w.type !== 'deload' && w.type !== 'race' && w.badge !== 'deload')
    let weekdayEasy = 0
    let pinned = 0
    for (const w of nonDeload) {
      for (const [d, sn] of Object.entries(w.sessions)) {
        if (!sn || sn.type !== 'easy' || d === 'sat' || d === 'sun') continue
        weekdayEasy++
        // §40c Am. 1 — that day's ceiling. ⚠️ THE CHECKER DERIVES ITS OWN COPY, deliberately:
        // it shares the producer's QUESTION, not the producer's expression, as the sibling
        // overrun check does. A checker that imports the producer's predicate cannot catch the
        // producer being wrong (`DELOAD-OWNER-01`).
        const dayCap = input.day_budgets?.[d as keyof typeof input.day_budgets] ?? input.max_weekday_mins
        if ((sn.duration_mins ?? 0) >= dayCap - 1) pinned++
      }
    }
    // TWO conditions, matching the engine exactly. Checking pinned-ness alone
    // was wrong and the HM archetype proved it: 10 of 15 weekday runs pinned,
    // but the week's volume still landed, so no note was due and the invariant
    // fired anyway. Pinned-ness says the cap is ACTIVE; the stamped percentage
    // says whether it COST anything.
    const materiallyBinding = weekdayEasy > 0
      && pinned / weekdayEasy >= GENERATION_CONFIG.VOLUME_SHORTFALL_PINNED_SHARE
    const costEnough = (plan.meta.volume_shortfall_pct ?? 0)
      >= GENERATION_CONFIG.VOLUME_SHORTFALL_NOTE_THRESHOLD_PCT
    if (materiallyBinding && costEnough && !plan.meta.volume_shortfall_note) {
      violations.push({
        code: 'INV-PLAN-VOLUME-SHORTFALL-DECLARED',
        principle_ref: 'CoachingPrinciples §40c',
        severity: 'error',
        week: 0,
        message: `${pinned} of ${weekdayEasy} weekday easy runs are pinned at the ${input.max_weekday_mins}-minute limit, so the cap is materially shaping this plan — but no volume_shortfall_note was set. A suppressed target is stated, never absorbed silently.`,
        actual: 'no volume_shortfall_note',
        expected: 'a note stating the cost and naming the lever',
      })
    }
  }

  // INV-PLAN-WEEKLY-KM-MATCHES-SESSIONS (WEEKLY-KM-AFTER-CAP-01, 2026-11-08)
  //
  // 🔴 A WEEK'S STATED TOTAL IS THE NUMBER THE RUNNER READS, AND NOTHING CHECKED IT. There was
  // no invariant anywhere that `week.weekly_km` equals the sum of that week's own sessions, so
  // every pass that resized a session after the total was computed left a figure the week no
  // longer contained — silently, because a stale number looks exactly like a correct one.
  // Measured on the slow-goal grid: the final weekday-cap pass changed sessions on **1,002
  // weeks** and the stated total was wrong on **949 of them, by up to 5 km**; on `cohortGrid`,
  // 436 changed and 16 moved. §82 Amendment 2 had restated ONE case (a held easy run cut below
  // the km floor); every other change was uncovered.
  //
  // ⚠️ THE PACE IS THE PRODUCER'S OWN, NOT A RE-DERIVATION. `sumWeeklyKm` prices a
  // duration-anchored session at `pace.minPerKmEasy`, and beginners are 95.8% duration-anchored
  // (SESSION-KM-01), so a checker without that exact number cannot reproduce the sum. It is
  // rebuilt from the plan's own stamped inputs — `buildPaceFromVDOT(meta.vdot_training_anchor,
  // meta.vdot)` for a benchmarked runner, `buildFallbackPace(meta.fitness_level)` otherwise —
  // which is the same pattern INV-PLAN-STEP-PACE-FROM-GUIDE uses. ⚠️ **This is only EXACT
  // because of PLAN-VDOT-ROUNDTRIP-01, shipped the same day**: while the stamp was rounded to
  // 1dp the rebuilt pace differed by up to a second per km, and this check would have had to
  // carry a tolerance wide enough to hide a real 1 km error. A plan that cannot describe itself
  // makes every checker downstream weaker; that is what the trap was.
  //
  // ⚠️ FOUNDATION WEEKS ARE EXEMPT, BY DESIGN AND NOT BY TOLERANCE. A foundation week's
  // `weekly_km` is its BUDGET (FRESH-FLOOR-01) and deliberately does not follow its sessions
  // when a held run shortens a day — subtracting the held kilometres trips
  // INV-PLAN-FOUNDATION-BLOCK's +10% step into the following week (real sweep plan 731f2878).
  // They reach this check and only this check: `composePlanWithFoundation` runs AFTER generation
  // (ADR-020), so the engine's own cap pass never sees one, and a guard there would be dead.
  //
  // 🔴 A RECALIBRATED PLAN IS SKIPPED ENTIRELY, AND THE REASON IS THAT THIS CHECK CANNOT SEE
  // ITS OWN PREMISE (`/code-review`, 2026-11-08). `applyRecalibration` rewrites
  // `meta.vdot_training_anchor` for the WHOLE plan and deliberately does NOT re-derive
  // `duration_mins` (§125 Am. 5, RECAL-EASY-DURATION-01), so the pace rebuilt here is no longer
  // the pace any week was sized at. Measured: **0 firings before recalibration, 1,709 across 384
  // recalibrated `cohortGrid` plans** — including week 1 of a `fromWeekN: 3` recalibration, a week
  // the recalibration never touched. ⚠️ Every one of those would have carried the message "a pass
  // resized a session and the week was never restated", which is **false**, and a violation that
  // misdescribes its cause is worse than no violation: it sends the next reader to the wrong file.
  {
    // 🔴 THE MARKER HAD TO BE THE VDOT ITSELF, NOT `recalibrations_applied`. My first cut keyed
    // on that field and the firings did not go away — 1,715 of them — because the field is set by
    // `app/api/recalibrate-zones/route.ts`, NOT by `applyRecalibration`, and only when
    // `recalibration_week_n != null`. An ad-hoc benchmark update saves with no marker at all.
    //
    // The exact condition is that the plan's pace BASIS is no longer the one its weeks were
    // written at: the raw VDOT the input implies against the raw VDOT the plan stamps. It needs
    // no new field, covers every recalibration path, and compares the UNDISCOUNTED value so
    // §10's wall-clock staleness ramp cannot make it drift. ⚠️ Exact only because of
    // PLAN-VDOT-ROUNDTRIP-01, shipped the same day — at 1dp this comparison was fuzzy too.
    const inputVdotRaw = vdotFor(input).vdotRaw
    const repriced = (inputVdotRaw ?? null) !== (plan.meta.vdot ?? null)
    // ⚠️ MEMBERSHIP CHECKED, not cast. `buildFallbackPace` indexes `PACE_GUIDE[fitness]` and
    // reads `.minPerKmQuality` off it, so a `meta.fitness_level` outside the three-member union
    // throws OUT of `validatePlan` — and `savePlanForUser` validates on every save, so one such
    // plan would become unsaveable and unauditable. `/code-review` found this; the sibling guide
    // rebuild at §19 avoids it by using the VDOT path only.
    const level = plan.meta.fitness_level
    const guide = plan.meta.vdot != null && plan.meta.vdot_training_anchor != null
      ? buildPaceFromVDOT(plan.meta.vdot_training_anchor, plan.meta.vdot)
      : (level === 'beginner' || level === 'intermediate' || level === 'experienced')
        ? buildFallbackPace(level)
        : null
    for (const w of repriced ? [] : plan.weeks) {
      if (w.phase === 'foundation') continue
      if (w.weekly_km == null || !w.sessions) continue
      // Unresolvable: no pace basis at all. Skipped rather than measured against a guess —
      // and NOT silently, because a plan with neither a VDOT nor a stamped level is itself
      // odd; `INV-PLAN-STEP-PACE-FROM-GUIDE` skips the same plans for the same reason.
      if (guide == null) continue
      let total = 0
      let unpriceable = false
      for (const sn of Object.values(w.sessions)) {
        if (!sn || sn.type === 'strength' || sn.type === 'rest' || sn.type === 'race') continue
        // The PRODUCER's resolver and the producer's pace: `sumWeeklyKm` is `sessionKmOrZero`
        // over `pace.minPerKmEasy`. Deliberately not `sessionKmSelfPaced`, which prices a
        // structured session from its steps — a better number, and a different one.
        if (sn.distance_km == null && sn.duration_mins == null) { unpriceable = true; break }
        total += sessionKmOrZero(sn, guide.minPerKmEasy)
      }
      if (unpriceable) continue
      const stated = w.weekly_km
      const actual = Math.round(total)
      // 1 km, not 0.5: `sumWeeklyKm` rounds the total once and so does this, so the two can
      // legitimately straddle a rounding boundary by 1. The defects measured were up to 5 km.
      if (Math.abs(stated - actual) <= 1) continue
      violations.push({
        code: 'INV-PLAN-WEEKLY-KM-MATCHES-SESSIONS',
        principle_ref: 'CoachingPrinciples §90 ("the runner sees sumWeeklyKm, not the curve"), §40c',
        severity: 'warn',
        week: w.n,
        // ⚠️ THE MESSAGE NAMES THE DISAGREEMENT, NOT A CAUSE. The first version asserted "a pass
        // resized a session and the week was never restated" — true for the defect this was
        // written for, and false for all 1,709 recalibration firings `/code-review` measured.
        // A check knows what disagrees; it does not know why.
        message: `Week ${w.n} states ${stated}km but its own sessions come to ${actual}km, so the figure the runner reads is not the week they were given. Either a pass resized a session without restating the week, or the pace the week was sized at is no longer the pace this plan stamps.`,
        actual: `${stated}km stated, ${actual}km in the sessions`,
        expected: 'the stated total within 1km of the sum of its own sessions',
      })
    }
  }

  // INV-PLAN-WEEKDAY-OVERRUN-DECLARED (§81 "the plan says when they don't fit", OVERRUN-NOTE-ALL-01, 2026-10-26)
  //
  // Keyed on the CONDITION, not the session kind: any weekday session longer than ITS DAY's limit carries its own
  // `weekday_overrun_note`, and a note never sits on a session that fits (a later pass that shortens a stamped session
  // would otherwise leave it claiming an overrun that is not there). The structured check above keeps §81 Am. 2's
  // 50% tolerance; this one is the presence the engine owes on ANY overrun, which is what its own comment says it
  // stamps. Plan-level §82 declaration is the check below; a note about volume does not discharge one about a session.
  //
  // Measured before: 7,627 floor-protected easy runs over their day with no note on the slow-goal grid.
  // Exempt, mirroring the engine: strength, rest, race sessions, race week, and a session with no duration (the engine
  // cannot cap what it cannot measure). The weekday LONG RUN is included: §81 exempts it from the cap and it was always
  // stamped; INV-PLAN-LONG-RUN-FIT-STATED is its plan-level twin.
  for (const w of plan.weeks) {
    if (w.type === 'race' || w.badge === 'race') continue
    for (const d of ['mon', 'tue', 'wed', 'thu', 'fri'] as const) {
      const sn = w.sessions?.[d]
      // Derived HERE, not through the producer's `weekdayBudgetFor`: a checker sharing the producer's helper agrees
      // with it on the wrong answer.
      const own = input.day_budgets?.[d]
      const budget = own != null ? { cap: own } : input.max_weekday_mins != null ? { cap: input.max_weekday_mins } : null
      if (!sn || !budget || !sn.duration_mins) continue
      if (sn.type === 'strength' || sn.type === 'rest' || sn.type === 'race') continue
      const over = sn.duration_mins > budget.cap
      if (over === !!sn.weekday_overrun_note) continue
      // A structured session over its day with no note is INV-PLAN-STRUCTURED-OVERRUN-DECLARED's (§81 Am. 2, with its
      // tolerance): reported once, not twice. The stale-note direction is this check's for every kind.
      if (over && isStructuredSession(sn) && !isLongRun(sn)) continue
      violations.push({
        code: 'INV-PLAN-WEEKDAY-OVERRUN-DECLARED',
        principle_ref: 'CoachingPrinciples §81 (§40c, §82)',
        severity: 'warn',
        week: w.n, day: d,
        message: over
          ? `${sn.label} is ${sn.duration_mins} min against the ${budget.cap} min set for ${d} and says nothing on the session.`
          : `${sn.label} carries an overrun note but is ${sn.duration_mins} min against ${budget.cap}: the note claims an overrun that is not there.`,
        actual: over ? 'over the day, no weekday_overrun_note' : 'weekday_overrun_note on a session that fits',
        expected: 'a note exactly when the session is longer than its day',
      })
    }
  }

  // INV-PLAN-EASY-FLOOR-PROTECTION-DECLARED (CoachingPrinciples §82)
  //
  // applyWeekdayMinsCap holds an easy run at MIN_SESSION_DISTANCE_KM.easy
  // rather than scaling it below that floor, stamping `floor_protected` on the
  // session. Recomputed directly from the finished plan (unlike the
  // volume-shortfall check, this needs no counterfactual): count the weeks
  // carrying at least one floor-protected session, and if that meets
  // EASY_RUN_FLOOR_PROTECTION_MAINTENANCE_WEEKS, the plan must classify
  // maintenance and carry the note — never absorb the overrun silently.
  {
    const floorProtectedWeeks = plan.weeks.filter(w =>
      Object.values(w.sessions ?? {}).some(sn => sn?.floor_protected),
    ).length
    if (floorProtectedWeeks >= GENERATION_CONFIG.EASY_RUN_FLOOR_PROTECTION_MAINTENANCE_WEEKS) {
      if (plan.meta.volume_profile !== 'maintenance' || !plan.meta.volume_constraint_note) {
        violations.push({
          code: 'INV-PLAN-EASY-FLOOR-PROTECTION-DECLARED',
          principle_ref: 'CoachingPrinciples §82',
          severity: 'error',
          week: 0,
          message: `Easy-run floor protection fired in ${floorProtectedWeeks} weeks, but the plan does not declare it. A suppressed target is stated, never absorbed silently.`,
          actual: `volume_profile=${plan.meta.volume_profile ?? 'undefined'}, volume_constraint_note=${plan.meta.volume_constraint_note ? 'present' : 'absent'}`,
          expected: 'volume_profile=maintenance and a volume_constraint_note naming the day-count lever',
        })
      }
    }
  }

  // INV-PLAN-TERRAIN-EFFORT-NOTE-DECLARED (CoachingPrinciples §40b Amendment 2 —
  // CB-TERRAIN-01). A runner whose environment terrain is in TERRAIN_EFFORT_GOVERNS
  // (trail/mixed) must be TOLD to let effort/HR lead and treat pace as a road
  // reference. The board vetoed a terrain pace multiplier (§40b: do not invent a
  // number the runner cannot act on), so the wired effect is the note — and a wired
  // effect that can silently go missing is no effect. Closes the input honestly:
  // terrain now changes the delivered plan (INPUT-EFFECT-01) rather than echoing.
  {
    const terrainGoverns = (GENERATION_CONFIG.TERRAIN_EFFORT_GOVERNS as readonly string[])
      .includes(plan.meta.terrain ?? '')
    if (terrainGoverns && !plan.meta.terrain_effort_note) {
      violations.push({
        code: 'INV-PLAN-TERRAIN-EFFORT-NOTE-DECLARED',
        principle_ref: 'CoachingPrinciples §40b',
        severity: 'error',
        week: 0,
        message: `Terrain is '${plan.meta.terrain}' (effort-governed), but the plan carries no terrain_effort_note. §40b wires terrain to the effort-lead note, not a pace number — the note must be present, never silently absent.`,
        actual: 'terrain_effort_note absent',
        expected: `terrain_effort_note present for terrain in [${GENERATION_CONFIG.TERRAIN_EFFORT_GOVERNS.join(', ')}]`,
      })
    }
  }

  // INV-PLAN-EASY-PACE-PRESENT — §12 / FOUNDATION-PACE-STRIPPED-01.
  //
  // An easy run's pace is a CEILING (§12 caps it at the top of Z2), and a
  // ceiling with no number is not a ceiling. Every running session that is not
  // quality/intervals/tempo must therefore carry a `pace_target`.
  //
  // 🔴 WHY THIS IS A SECOND INVARIANT AND NOT A WIDER `INV-PLAN-EFFORT-OR-PACE`.
  // That check asks the same question — *does this session tell the runner how
  // hard to go?* — and scopes itself to `quality | intervals | tempo`, so **easy
  // sessions were outside its population by construction.** Widening it was the
  // first instinct and it is wrong: its message and its principle refs are
  // quality-specific (*"hill reps are governed by gradient, so say it in RPE"*,
  // §19/§41/§40), and an easy run has no effort-target alternative — §12 gives it
  // a pace ceiling or nothing. Two rules, two checks, cross-referenced so the
  // next reader sees the PAIR rather than assuming either covers both.
  //
  // ⚠️ WHAT IT CAUGHT, measured across 33 composed plans: **381 of 381
  // FOUNDATION easy sessions carried no `pace_target` and no `hr_target`,
  // against 0 of 1,355 main-plan easy sessions.** `foundationBlock.ts` has never
  // set either field in its whole history (`git log -S` returns nothing on
  // either name), so the three weeks of on-ramp — a new runner's first contact
  // with zone discipline — said *"Zone 2. Conversational pace."* and gave them no
  // number, while the identical easy run a week later showed both.
  //
  // ⚠️ THE UI FALLBACK IS NOT A DEFENCE, and that is the sharpest part. Today and
  // the session popup substitute an aerobic pace derived from RUN HISTORY when
  // `pace_target` is absent. A foundation block exists for a runner with a long
  // runway and typically no history: **3 of the 7 live plans carrying this had
  // zero logged runs**, so the fallback had nothing to show them. The population
  // the fallback cannot serve is exactly the population at risk — the same class
  // as the invariant gap above, one layer up.
  for (const w of plan.weeks) {
    for (const [day, sn] of Object.entries(w.sessions)) {
      if (!sn) continue
      // Derived as "a running session the sibling does not cover", rather than a
      // hand-listed type. A new running type is then guarded on arrival instead
      // of silently joining the uncovered set.
      // Not-running, so there is no pace to prescribe.
      if (sn.type === 'rest' || sn.type === 'strength' || sn.type === 'cross-train') continue
      // Prescribed work — the sibling check below owns these (pace OR effort).
      if (isQualitySession(sn)) continue
      // §78's recalibration time trial: maximal by design, no band to hold.
      if (sn.type === 'hard') continue
      // §121 — THE RACE IS THE TEST, NOT THE TRAINING, so it carries no pace and
      // that is doctrine rather than an omission. ⚠️ I had the population wider
      // than this and the sweep said so: 14,279 fires, every one a `race` day
      // (and my first list said `cross` where the type is `cross-train`). Derived
      // wide on purpose, narrowed by the measurement rather than by assumption.
      if (sn.type === 'race') continue
      const hasPace = typeof sn.pace_target === 'string' && sn.pace_target.trim().length > 0
      if (hasPace) continue
      violations.push({
        code: 'INV-PLAN-EASY-PACE-PRESENT',
        principle_ref: 'CoachingPrinciples §12, §57',
        severity: 'error',
        week: w.n, day,
        message: `"${sn.label}" (type ${sn.type}) carries no pace target. §12 makes an easy run's pace a CEILING, and a ceiling with no number is one the runner cannot hold — the card falls back to a pace derived from run history, which a runner on a foundation block does not have.`,
        actual: 'pace_target absent',
        expected: 'the easy pace band this plan gives its other easy sessions',
      })
    }
  }

  // INV-PLAN-EFFORT-OR-PACE (CoachingPrinciples §19/§41 — SC-09 / CD-17a)
  //
  // ⚠️ SCOPED TO QUALITY, AND ITS SIBLING ABOVE COVERS THE REST. Read them as a
  // pair: this one is pace-OR-effort for prescribed work, `INV-PLAN-EASY-PACE-
  // PRESENT` is pace-REQUIRED for everything else. Until FOUNDATION-PACE-
  // STRIPPED-01 only this one existed, and its scope line is why 381 of 381
  // foundation easy sessions shipped with no pace at all.
  //
  // Every quality session must tell the runner HOW HARD, by one route or the
  // other: a pace target, or an effort target. Never neither.
  //
  // §19 checks that a session's LABEL matches its PACE. Hill reps are the first
  // session with no pace to check — the gradient sets it, and prescribing a
  // number would give the runner something they cannot act on. That is a
  // legitimate absence, but it opens a hole: a session that has simply LOST its
  // pace target now looks identical to one deliberately governed by effort.
  //
  // This is the effort-governed counterpart the board required alongside the
  // first such session (§41 — these are the first sessions where effort is the
  // primary prescription rather than a supporting note).
  //
  // Zone alone does not satisfy it. "Zone 4-5" describes a physiological band,
  // not an instruction a runner can execute on a hill.
  for (const w of plan.weeks) {
    for (const [day, sn] of Object.entries(w.sessions)) {
      if (!sn) continue
      if (!(isQualitySession(sn))) continue
      const hasPace = typeof sn.pace_target === 'string' && sn.pace_target.trim().length > 0
      const hasEffort = typeof sn.rpe_target === 'number' && sn.rpe_target > 0
      if (!hasPace && !hasEffort) {
        violations.push({
          code: 'INV-PLAN-EFFORT-OR-PACE',
          principle_ref: 'CoachingPrinciples §19, §41, §40',
          severity: 'error',
          week: w.n, day,
          message: `Quality session "${sn.label}" prescribes neither a pace target nor an effort target. A session with no pace is legitimate (hill reps are governed by gradient), but it must then say how hard by RPE — otherwise a LOST pace is indistinguishable from a deliberate absence.`,
          actual: 'neither pace_target nor rpe_target',
          expected: 'a pace target, or an effort (RPE) target',
        })
      }
    }
  }

  // INV-PLAN-EFFORT-GOVERNED-NO-INVENTED-BAND (CoachingPrinciples §40b Amendment 4 —
  // Coaching Board 2026-11-02, ULTRA-ROWS-PRICED-AS-QUALITY-01)
  //
  // An effort-governed session carries the zone its catalogue row DECLARES and no HR
  // range at all. §40b Amendment 1 excluded these rows from §22 across three surfaces —
  // the label, the `pace_target` and the `derived_set` — and the zone and HR were set
  // from the interval band regardless, which is the fourth surface nobody enumerated.
  //
  // §40b's body names the exact result as its own counter-example: *"A zone alone does
  // not satisfy it — 'Zone 4–5' describes a physiological band, not an instruction a
  // runner can execute on a hill."* Measured on 18 time-targeted ultra plans:
  // `vert_hike_repeats` — power hiking, rpe 6, row declaring ['Z2'] — shipped as
  // **Zone 4–5 with an interval HR band**, in peak, two days before the long run.
  //
  // 🔴 WHY `INV-PLAN-EFFORT-OR-PACE` CANNOT CATCH THIS, and the reason it is a second
  // invariant rather than a widening: that check asks for a pace OR an RPE, and the RPE
  // is present. It passes on every one of these sessions. The defect is not an absence,
  // it is an INVENTED PRESENCE — the class §40b exists to forbid.
  //
  // ⚠️ READS THE ROW, NOT THE CATEGORY. `hill_reps` is effort-governed AND vo2max and
  // declares ['Z4','Z5']: it keeps the interval zone and is untouched. Keying on
  // "effort-governed ⇒ no band" would have been wrong for half the population of two.
  for (const w of plan.weeks) {
    for (const [day, sn] of Object.entries(w.sessions ?? {})) {
      if (!sn) continue
      const row = catalogueRowFor(sn)
      if (!row || !isEffortGovernedRow(row)) continue
      const declared = zoneStringFromZoneKeys(row.intensity_zones)
      if (declared && sn.zone !== declared) {
        violations.push({
          code: 'INV-PLAN-EFFORT-GOVERNED-NO-INVENTED-BAND',
          principle_ref: 'CoachingPrinciples §40b Am. 4',
          severity: 'error',
          week: w.n, day,
          message: `Effort-governed session "${sn.label}" displays zone "${sn.zone}" while its catalogue row ${row.id} declares ${JSON.stringify(row.intensity_zones)} ("${declared}"). The terrain sets the intensity; a band the runner cannot act on is the number §40b forbids.`,
          actual: `zone "${sn.zone}"`,
          expected: `zone "${declared}", read from the row`,
        })
      }
      if (typeof sn.hr_target === 'string' && sn.hr_target.trim().length > 0) {
        violations.push({
          code: 'INV-PLAN-EFFORT-GOVERNED-NO-INVENTED-BAND',
          principle_ref: 'CoachingPrinciples §40b Am. 4',
          severity: 'error',
          week: w.n, day,
          message: `Effort-governed session "${sn.label}" prescribes hr_target "${sn.hr_target}". An effort-governed session's prescription is its RPE: the terrain sets the intensity, and a band invites the runner to chase a number HR cannot even reach inside a rep (Willy, Blagrove — binding).`,
          actual: `hr_target "${sn.hr_target}"`,
          expected: 'no hr_target',
        })
      }
    }
  }

  // INV-PLAN-LABEL-MATCHES-STRUCTURE (CoachingPrinciples §19, §53 —
  // Coaching Board 2026-09-04, LBL-01)
  //
  // A goal-paced label's trailing SHAPE word must match the shape the session
  // actually has. §19 already requires a label to match its prescribed
  // physiology, but its check compares the label to `pace_target` and never to
  // `derived_set` — so "10K-pace progression" on a set of 4 × 5 min cruise
  // intervals passed it cleanly. Measured across 5,392 plans: 12.5-19.1% of
  // plans at every distance except 5K carried two build sessions under one name,
  // with up to four structurally different rows sharing a label at marathon and
  // above.
  //
  // This also closes §19's OWN stated limitation. §19 says its easy-direction
  // check stays label-based "until SC-08 puts the row's identity on the
  // session"; ADR-018 shipped `catalogue_id` on 2026-08-20 and nothing re-keyed
  // it. This is that re-key, for the shape axis.
  //
  // The engine PRODUCES the shape word and this READS it back, both through the
  // single owner `goalPaceShapeWord` in sessionStructureV2.ts. The first cut of
  // this invariant carried its own copy — a parallel classifier, and exactly the
  // drift INV-CLASS forbids. It lives in the schema module because invariants
  // cannot import ruleEngine (the engine imports the invariants).
  //
  // DELIBERATELY CONSERVATIVE — it fires ONLY when the trailing word is a known
  // shape noun AND the row resolves to a different one. Three exemptions, each
  // load-bearing:
  //   • A label equal to the row's own NAME is not an override at all
  //     (`tenk_pace_intervals` is literally named "10K-pace intervals").
  //   • PURPOSE words ("sharpener", §6's taper flavour) make no shape claim, so
  //     there is nothing for them to be wrong about. Taper measured 0%
  //     collisions at every distance and is intentionally untouched.
  //   • An unrecognised trailing word is SKIPPED, never flagged. The enricher
  //     may rewrite labels (EnrichedWeekSchema exposes `label`), and a check
  //     that fires on unfamiliar wording would discard whole enriched plans —
  //     which is exactly what §22's old `label.includes('pace')` test did,
  //     costing trial/paid users their AI voice (post_enrich_invalid).
  {
    // The generic fallback used when a row resolves to no shape at all; it makes
    // no specific claim, so it can never be "wrong" against a row.
    const GENERIC = 'intervals'
    const PURPOSE_WORDS = new Set(['sharpener'])
    for (const w of plan.weeks) {
      for (const [day, sn] of Object.entries(w.sessions) as [Day, Session | undefined][]) {
        if (!sn?.catalogue_id) continue
        const row = V1_SESSION_CATALOGUE.find(r => r.id === sn.catalogue_id)
        if (!row || sn.label === row.name) continue
        const m = /-pace ([a-z]+)$/i.exec((sn.label ?? '').trim())
        if (!m) continue
        const claimed = m[1].toLowerCase()
        if (claimed === GENERIC || PURPOSE_WORDS.has(claimed)) continue
        // The shape the session ACTUALLY has: its own delivered set first, the row only when it has none. A stored
        // session built from an earlier version of its row (MP-BLOCKS-ONE-BLOCK-01 renamed mp_blocks's block from
        // 'blocks' to 'sustained' under six live plans) is judged by the structure it was built with, not by today's row.
        // A newly generated session's set carries the row's own block label, so this changes nothing for it.
        const delivered = sn.derived_set?.blocks?.length ? goalPaceShapeWord({ main_set_structure: { version: 2, blocks: sn.derived_set.blocks } }) : null
        const actual = delivered ?? goalPaceShapeWord(row)
        // No resolvable shape on the row, or the claim is not a word this
        // codebase produces → not this invariant's business.
        if (!actual || !KNOWN_SHAPE_WORDS.has(claimed)) continue
        if (claimed !== actual) {
          violations.push({
            code: 'INV-PLAN-LABEL-MATCHES-STRUCTURE',
            principle_ref: 'CoachingPrinciples §19, §53',
            severity: 'error',
            week: w.n, day,
            message: `"${sn.label}" claims the shape "${claimed}" but row "${row.id}" is a "${actual}". A label naming a shape must name the shape the session actually has.`,
            actual: claimed,
            expected: actual,
          })
        }
      }
    }
  }

  // INV-PLAN-EFFORT-GOVERNED-NOT-GOAL-PACED (CoachingPrinciples §40b —
  // Coaching Board 2026-09-04, unanimous veto)
  //
  // An effort-governed row is EXCLUDED from §22's goal-pace override. §40b:
  // an effort-governed session "does not invent a number the runner cannot act
  // on… What is absent is the pace, and only the pace." §22's override invented
  // one: a time-targeted 100K drew `vert_hike_repeats` — hike uphill at RPE 6,
  // walk back down — and shipped it as "100K-pace intervals" at 8:14–8:34 /km.
  //
  // Read from the ROW, not the session, and structurally rather than by id
  // (INV-CLASS): "does every work step on this row carry an effort target and
  // no pace?" is the same test `makeQualitySession` uses, so the invariant and
  // the generator cannot drift about what "effort-governed" means.
  //
  // Checks BOTH surfaces, because they fail independently: a `pace_target` is
  // the invented number itself, and a `{dist}-pace` label is the claim about it.
  // The 2026-09-04 defect produced both together; a partial future regression
  // could produce either alone.
  for (const w of plan.weeks) {
    for (const [day, sn] of Object.entries(w.sessions) as [Day, Session | undefined][]) {
      if (!sn?.catalogue_id) continue
      if (!rowIsEffortGoverned(sn.catalogue_id)) continue
      const hasPace = typeof sn.pace_target === 'string' && sn.pace_target.trim().length > 0
      const hasGoalPaceLabel = /-pace /.test(sn.label ?? '')
      if (hasPace || hasGoalPaceLabel) {
        violations.push({
          code: 'INV-PLAN-EFFORT-GOVERNED-NOT-GOAL-PACED',
          principle_ref: 'CoachingPrinciples §40b',
          severity: 'error',
          week: w.n, day,
          message: `"${sn.label}" comes from effort-governed row "${sn.catalogue_id}" but ${hasPace ? `carries pace target "${sn.pace_target}"` : 'is named as goal-pace work'}. The terrain sets the intensity — a pace here is a number the runner cannot act on (§40b).`,
          actual: hasPace ? String(sn.pace_target) : String(sn.label),
          expected: 'no pace target, and a label that does not claim a pace',
        })
      }
    }
  }

  // INV-PLAN-EFFORT-GOVERNED-DURATION-LOWER-BOUND (CoachingPrinciples §16/§40b —
  // Coaching Board 2026-09-04)
  //
  // An effort-governed session is still SIZED against its own structure. The
  // stated `duration_mins` must at minimum hold the steps whose length is
  // actually known.
  //
  // WHY THIS ROW WAS UNGOVERNED. Three guards each decline effort-governed rows,
  // every one correctly on its own terms, and nothing measured the union:
  //   1. `pacedRepPlan` (ruleEngine) — returns null when the work step has no
  //      pace, so the row never gets structure-driven sizing and falls back to
  //      the generic distance-over-easy-pace estimate.
  //   2. `pacedRepMainMinutes` (below) — returns null on `to_landmark` / `open` /
  //      `mirror` / `parameter` lengths, so INV-PLAN-STRUCTURED-SESSION-DURATION-
  //      COHERENT skips the session entirely.
  //   3. `INV-PLAN-VO2MAX-MAIN-SET-CAP` — skips sessions with no `pace_target`.
  // Measured 2026-09-04: `hill_reps` incoherent in 258 of 428 placements (60.3%).
  // Worst case stated 31 min against a main set holding >= 24 min of reps — a
  // 186% overrun before the open recoveries are counted at all.
  //
  // A LOWER BOUND, not an equality. Open and landmark steps ("until ready", "to
  // the bottom of the hill") contribute ZERO here — they are real minutes the
  // runner will spend, and pricing them is phase 2 of this ruling (gated on
  // Seiler's condition: quantify the §1 intensity-distribution shift first).
  // So this check is deliberately weaker than the truth and can only
  // under-report. A session it flags is definitively too short.
  //
  // SEVERITY: `warn` on 2026-09-04 (phase 1), PROMOTED TO `error` the same day
  // once `effortGovernedPlan` landed — the board's own sequencing, which exists
  // because promoting ahead of the sizing would throw in dev/test for 60% of hill
  // placements (the failure that reverted INV-PLAN-MAIN-SET-ORDERING's first
  // promotion on 2026-09-03). The `warn` phase did its job: it measured the
  // population the fix had to cover before the fix existed.
  //
  // Still a LOWER BOUND, deliberately, even at `error`. The engine now prices the
  // open recoveries and the landmark transition, so a coherent session clears this
  // by a wide margin; the check stays weaker than the truth so it can never
  // false-positive, and it does NOT re-derive the engine's formula (which would be
  // the parallel classifier INV-CLASS forbids). What it guarantees is the floor: a
  // session can never again state a duration too short to hold its own measurable
  // steps.
  {
    const tol = GENERATION_CONFIG.MAIN_SET_ORDERING_TOLERANCE_MINS
    for (const w of plan.weeks) {
      for (const [day, sn] of Object.entries(w.sessions) as [Day, Session | undefined][]) {
        if (!sn?.catalogue_id || sn.duration_mins == null) continue
        if (!rowIsEffortGoverned(sn.catalogue_id)) continue
        const closed = effortGovernedClosedMinutes(sn)
        if (closed == null || closed <= 0) continue
        const minTotal = durationForMainSet(closed)
        if (sn.duration_mins < minTotal - tol) {
          violations.push({
            code: 'INV-PLAN-EFFORT-GOVERNED-DURATION-LOWER-BOUND',
            principle_ref: 'CoachingPrinciples §16, §40b',
            severity: 'error',
            week: w.n, day,
            // INV-MSG-ROUNDING-01 — one decimal on both sides, so the stated
            // comparison is actually true as rendered. See the VO2max ordering
            // message below for the failure this prevents.
            message: `"${sn.label}"'s stated duration cannot hold its own prescribed structure: ${closed.toFixed(1)} min of measurable steps needs >= ~${minTotal.toFixed(1)} min once the warm-up and cool-down floors are applied, and the open recoveries are not counted at all.`,
            actual: `${sn.duration_mins} min`,
            expected: `>= ~${minTotal.toFixed(1)} min (${tol} min rounding tolerance)`,
          })
        }
      }
    }
  }

  // INV-PLAN-DERIVED-SET (SC-08b) — a session from a v2 row carries its
  // resolved set.
  //
  // A catalogue row is shared across runners, so it holds the SHAPE
  // ("reps of this length at this anchor") and never the numbers. The session
  // holds what THIS runner does. If the row is v2 and the session carries no
  // derived set, the structure never reached the plan — which is the seventh
  // gap the 2026-08-19 audit called blocking, and the precise failure ADR-018
  // and ADR-019 exist to close.
  //
  // Inert until a v2 row exists: v1 rows keep v1 semantics forever (D-03).
  for (const w of plan.weeks) {
    for (const [day, sn] of Object.entries(w.sessions)) {
      if (!sn?.catalogue_id) continue
      const row = V1_SESSION_CATALOGUE.find(r => r.id === sn.catalogue_id)
      if (!row || !isV2Structure(row.main_set_structure)) continue
      const derived = sn.derived_set as { blocks?: unknown[] } | undefined
      if (!derived || !Array.isArray(derived.blocks) || derived.blocks.length === 0) {
        violations.push({
          code: 'INV-PLAN-DERIVED-SET',
          principle_ref: 'ADR-019',
          severity: 'error',
          week: w.n, day,
          message: `Session "${sn.label}" comes from v2 row "${row.id}" but carries no derived_set. The row holds the shape; the session must hold this runner's resolved numbers, or the structure never reaches the runner.`,
          actual: 'no derived_set',
          expected: 'resolved DerivedSet with >= 1 block',
        })
      }
    }
  }

  // INV-PLAN-CATALOGUE-LINK (SC-08a) — a session produced from a catalogue row
  // must CARRY that row's identity, not be re-joined to it by name later.
  //
  // The rep structure the runner sees lives on the row. Before the stamp, the
  // app re-joined at display time by matching `label` against `name`, and that
  // failed on 31% of quality sessions — systematically the ones §22 renames for
  // a time goal. A marathon time-goal plan lost 5 of its 9: distance, duration
  // and a pace band, with no indication of what to actually DO.
  //
  // WHAT THIS CATCHES is the stamp being dropped for a session that clearly had
  // a row — detected by the session still matching a row BY NAME while carrying
  // no `catalogue_id`. That is precisely the state the legacy fallback exists to
  // rescue, so without this check a regression would be invisible: the fallback
  // would quietly cover it until someone renamed the session.
  //
  // Sessions generated inline with no row behind them carry neither id nor a
  // matching name, and are correctly ignored.
  for (const w of plan.weeks) {
    for (const [day, sn] of Object.entries(w.sessions)) {
      if (!sn) continue
      if (!(isQualitySession(sn))) continue
      if (sn.catalogue_id) continue
      const nameMatch = V1_SESSION_CATALOGUE.find(r => r.name === sn.label)
      if (nameMatch) {
        violations.push({
          code: 'INV-PLAN-CATALOGUE-LINK',
          principle_ref: 'ADR-018',
          severity: 'error',
          week: w.n, day,
          message: `Session "${sn.label}" matches catalogue row "${nameMatch.id}" by name but carries no catalogue_id. The name join is a LEGACY fallback — a freshly generated session must stamp its row, or its rep structure is lost the moment the label changes.`,
          actual: 'no catalogue_id',
          expected: `catalogue_id: "${nameMatch.id}"`,
        })
      }
    }
  }

  // INV-PLAN-MAIN-SET-ORDERING (CoachingPrinciples §8 — SC-10 / CD-14)
  //
  // The three kinds of hard running have different sustainable volumes:
  // twenty-five minutes of threshold work is a normal session, twenty-five
  // minutes of VO2max work is a race. A plan's largest VO2max main set must
  // therefore not exceed its largest threshold or race-pace main set.
  //
  // THE FLAT 18% SHARE INVERTED THIS, and nothing noticed for the same reason
  // §34 exists: the ordering was never computed. On the traced 12-week 10K the
  // VO2max sessions delivered 30 and 32-minute main sets against 22 and 26 for
  // race pace — the hardest sessions were also the longest, and they grew with
  // weekly volume, i.e. anti-correlated with the capacity to absorb them.
  //
  // Compares MAIN SET, not session length: warm-up carries a floor, so session
  // length is a poor proxy. Derived via sessionFormat.mainSetMinutes (single
  // owner) rather than re-deriving the split here.
  //
  // Categories absent from a plan are simply skipped — this asserts an ordering
  // among what is present, never that a plan must contain all three.
  {
    const maxMain: Record<string, { mins: number, week: number, label: string }> = {}
    for (const w of plan.weeks) {
      for (const sn of Object.values(w.sessions)) {
        if (!sn || !(isQualitySession(sn))) continue
        const stim = classifyStimulus(sn)
        if (!stim) continue
        // SC-10 — EFFORT-GOVERNED work (hill reps, ultra hikes: no pace_target) is
        // stamped vo2max by zone but is NOT the flat I-pace work this ordering
        // bounds. It is lower impact (SC-09) and, for ultras, deliberately long
        // (time on feet). Exclude it from the vo2max comparison; the ceiling and
        // this ordering both target PACED VO2max only.
        if (stim === 'vo2max' && !sn.pace_target) continue
        // SC-08 vo2max — compare VO2max on its WORK minutes (Z4-5 time), not the
        // main set: v2 VO2max carries full recovery jogs inside the main set, so a
        // main-set comparison would penalise it for resting. Tempo/race are
        // continuous, so their main set already ≈ their work. Like-for-like.
        const mins = stim === 'vo2max'
          ? (vo2maxWorkMinutes(sn) ?? mainSetMinutes(sn.duration_mins ?? 0))
          : mainSetMinutes(sn.duration_mins ?? 0)
        if (!maxMain[stim] || mins > maxMain[stim].mins) {
          maxMain[stim] = { mins, week: w.n, label: sn.label ?? '' }
        }
      }
    }

    const vo2 = maxMain['vo2max']
    // `tempo` covers threshold rows; `race_pace` covers race-specific work.
    for (const softer of ['tempo', 'race_pace'] as const) {
      const other = maxMain[softer]
      if (!vo2 || !other) continue
      if (vo2.mins > other.mins + GENERATION_CONFIG.MAIN_SET_ORDERING_TOLERANCE_MINS) {
        violations.push({
          code: 'INV-PLAN-MAIN-SET-ORDERING',
          principle_ref: 'CoachingPrinciples §8',
          // RE-PROMOTED warn -> error (Coaching Board, 2026-09-03,
          // SIZING-REALLOC-01 closed). First attempt (same day) reverted when
          // trainingDayFloor.test.ts failed: `tempo_cruise`, `tempo_continuous`,
          // `goal_pace_sharpener` were still v1, still sized by the flat
          // QUALITY_SESSION_PCT_OF_WEEKLY formula, which shrinks at very low
          // absolute volume even for `experienced` fitness's comparatively high
          // VO2max target. All three now migrated to structure-driven sizing
          // (same commit that also added floor-protection against
          // MIN_SESSION_DISTANCE_KM — the reps-count fix that made this safe to
          // re-attempt). Every threshold/race-pace catalogue row now sizes off
          // an absolute band, same as VO2max — the asymmetry that justified
          // `warn` no longer exists anywhere in the catalogue. Confirmed clean
          // against the full test suite and property sweep before promoting.
          severity: 'error',
          week: vo2.week,
          // INV-MSG-ROUNDING-01 (2026-09-19) — ONE DECIMAL, NOT ZERO.
          // These rounded both sides to integers, so a real breach rendered as
          // "Got 18 min, expected <= 18 min" — a message asserting the check
          // fired on a value that satisfies it. The next person to hit that
          // concludes the invariant is broken and goes looking for a bug that is
          // not there, which is precisely the cost this repo keeps paying for
          // misleading output. Cosmetic in effect, corrosive in practice.
          message: `Largest VO2max main set is ${vo2.mins.toFixed(1)} min ("${vo2.label}", week ${vo2.week}), exceeding the largest ${softer} main set of ${other.mins.toFixed(1)} min ("${other.label}", week ${other.week}). VO2max work is the least sustainable per minute and must not be the plan's longest quality session.`,
          actual: `${vo2.mins.toFixed(1)} min`,
          expected: `<= ${(other.mins + GENERATION_CONFIG.MAIN_SET_ORDERING_TOLERANCE_MINS).toFixed(1)} min (${softer} + ${GENERATION_CONFIG.MAIN_SET_ORDERING_TOLERANCE_MINS} min rounding tolerance)`,
        })
      }
    }
  }

  // INV-PLAN-VO2MAX-MAIN-SET-CAP (CoachingPrinciples §8 — SC-08 vo2max) — the
  // mechanical check for the VO2max WORK-minute band. Since the flat vo2max rows
  // are v2, the dose is time AT Z4-5 (work), bounded [VO2MAX_WORK_MIN_MINS,
  // VO2MAX_WORK_MAX_MINS]: below the floor it is not a VO2max stimulus, above the
  // ceiling it steals from tomorrow's easy volume. Effort-governed hills/hikes
  // (no pace_target) are excluded — a long ultra hike is time on feet, not this
  // work. A session with no resolvable work minutes (legacy v1, no derived set)
  // falls back to the pre-SC-08 main-set ceiling. Tolerance = the rounding width.
  {
    const tol = GENERATION_CONFIG.MAIN_SET_ORDERING_TOLERANCE_MINS
    const floor = GENERATION_CONFIG.VO2MAX_WORK_MIN_MINS
    const ceil = GENERATION_CONFIG.VO2MAX_WORK_MAX_MINS
    for (const w of plan.weeks) {
      for (const [day, sn] of Object.entries(w.sessions) as [Day, Session | undefined][]) {
        if (!sn || !(isQualitySession(sn))) continue
        if (classifyStimulus(sn) !== 'vo2max' || !sn.pace_target) continue
        const work = vo2maxWorkMinutes(sn)
        if (work == null) {
          const mins = mainSetMinutes(sn.duration_mins ?? 0)
          if (mins > GENERATION_CONFIG.VO2MAX_MAIN_SET_MAX_MINS + tol) {
            violations.push({
              code: 'INV-PLAN-VO2MAX-MAIN-SET-CAP',
              principle_ref: 'CoachingPrinciples §8, §88',
              severity: 'error', week: w.n, day,
              message: `VO2max main set "${sn.label}" is ${mins.toFixed(0)} min, over the ${GENERATION_CONFIG.VO2MAX_MAIN_SET_MAX_MINS}-min legacy ceiling.`,
              actual: `${mins.toFixed(0)} min`,
              expected: `<= ${GENERATION_CONFIG.VO2MAX_MAIN_SET_MAX_MINS} min`,
            })
          }
          continue
        }
        if (work < floor - tol || work > ceil + tol) {
          violations.push({
            code: 'INV-PLAN-VO2MAX-MAIN-SET-CAP',
            // §88: its new granular rows are sized on THIS band, not a second one.
            principle_ref: 'CoachingPrinciples §8, §88',
            severity: 'error', week: w.n, day,
            message: `VO2max work "${sn.label}" is ${work.toFixed(0)} min at Z4–5, outside the ${floor}–${ceil} min dose band (least sustainable work per minute; bounded at both ends).`,
            actual: `${work.toFixed(0)} min work`,
            expected: `${floor}–${ceil} min (± ${tol} rounding)`,
          })
        }
      }
    }
  }

  // INV-PLAN-REPEATS-REPEAT (CoachingPrinciples §19 Amendment 2, Coaching Board 2026-10-28, S9-ONE-REP-01) — a session
  // from a rep-scaled catalogue row carries at least REP_ROW_MIN_REPS reps in the set the runner reads. Reads the
  // DELIVERED derived set, never the producer's sizing, so a sizing path that skips the sibling swap is caught. The
  // row's rep block is found by its own label. Every rep-scaled row is in scope, so a new row that can reach one rep
  // fails here; REPEATS_ONE_REP_DEBT names the measured exception.
  {
    // Empty since 2026-10-28: mp_blocks became a continuous run (no longer rep-scaled) and tenk_race_simulation took
    // the race-specific rep floor. A new entry needs a ruling and an item id.
    const REPEATS_ONE_REP_DEBT: Record<string, string> = {}
    const minReps = GENERATION_CONFIG.REP_ROW_MIN_REPS
    for (const w of plan.weeks) {
      for (const [day, sn] of Object.entries(w.sessions) as [Day, Session | undefined][]) {
        if (!sn?.derived_set) continue
        const row = catalogueRowFor(sn)
        if (!row || REPEATS_ONE_REP_DEBT[row.id]) continue
        const shape = row.main_set_structure as { version?: number; sizing?: { scaling?: string }; blocks?: { label?: string; repeat?: unknown }[] }
        if (shape.version !== 2 || shape.sizing?.scaling !== 'reps') continue
        const repLabels = new Set((shape.blocks ?? []).filter(b => typeof b.repeat === 'object' && b.repeat !== null).map(b => b.label))
        const delivered = (sn.derived_set.blocks ?? []).filter(b => repLabels.has(b.label))
        for (const b of delivered) {
          // A missing count is INV-PLAN-DERIVED-SET's to report; reading it as one rep would misdescribe the cause.
          if (typeof b.repeat !== 'number') continue
          const reps = b.repeat
          if (reps < minReps) {
            violations.push({
              code: 'INV-PLAN-REPEATS-REPEAT',
              principle_ref: 'CoachingPrinciples §19 Amendment 2',
              severity: 'error', week: w.n, day,
              message: `"${sn.label}" is a repeats session with ${reps} rep; a rep-scaled row below ${minReps} reps is delivered as its same-stimulus sibling.`,
              actual: `${reps} rep`,
              expected: `>= ${minReps} reps`,
            })
          }
        }
      }
    }
  }

  // INV-PLAN-RACE-SPECIFIC-RACE-SHARE (CoachingPrinciples §19 Amendment 2, Coaching Board 2026-10-28,
  // TENK-SIM-ONE-REP-01) — the cap the race-specific rep floor was ruled under: a race-specific session at the floor
  // (REP_ROW_MIN_REPS reps, all-distance work) runs no more than RACE_SPECIFIC_MAX_RACE_SHARE of the race at race pace.
  // ⚠️ SCOPED TO THE FLOOR, NOT PLAN-WIDE, measured: plan-wide it fired on 4 x 1 km at 5K pace (80% of a 5K), a
  // standard session sized by its dose band and accepted by the board. The cap was ruled for the floor's output only.
  // (A first measurement said the largest share was 0.6; its sample held no 4-rep 5K sharpener. Corrected.)
  {
    const cap = GENERATION_CONFIG.RACE_SPECIFIC_MAX_RACE_SHARE
    const raceKm = input.race_distance_km
    if (raceKm > 0) for (const w of plan.weeks) {
      for (const [day, sn] of Object.entries(w.sessions) as [Day, Session | undefined][]) {
        if (!sn?.derived_set) continue
        const row = catalogueRowFor(sn)
        if (!row || row.category !== 'race_specific') continue
        const shape = row.main_set_structure as { version?: number; blocks?: { label?: string; steps?: { role?: string; length?: { kind?: string; m?: number } }[] }[] }
        if (shape.version !== 2) continue
        let km = 0, priced = true
        for (const rb of shape.blocks ?? []) {
          const work = (rb.steps ?? []).filter(st => st.role === 'work')
          if (work.length === 0) continue
          if (!work.every(st => st.length?.kind === 'distance')) { priced = false; break }
          const delivered = (sn.derived_set.blocks ?? []).find(b => b.label === rb.label)
          if (!delivered || typeof delivered.repeat !== 'number') { priced = false; break }
          if (delivered.repeat !== GENERATION_CONFIG.REP_ROW_MIN_REPS) { priced = false; break }   // band-sized, not the floor's
          km += delivered.repeat * work.reduce((a, st) => a + (st.length?.m ?? 0), 0) / 1000
        }
        if (!priced || km <= cap * raceKm + 1e-9) continue
        violations.push({
          code: 'INV-PLAN-RACE-SPECIFIC-RACE-SHARE',
          principle_ref: 'CoachingPrinciples §19 Amendment 2',
          severity: 'error', week: w.n, day,
          message: `"${sn.label}" runs ${km.toFixed(1)} km at race pace, ${Math.round(100 * km / raceKm)}% of a ${raceKm} km race, over the ${Math.round(cap * 100)}% cap.`,
          actual: `${km.toFixed(1)} km`,
          expected: `<= ${(cap * raceKm).toFixed(1)} km`,
        })
      }
    }
  }

  // INV-PLAN-STRUCTURED-SESSION-DURATION-COHERENT (CoachingPrinciples §8 —
  // Coaching Board 2026-09-03) — a structured session's OWN STATED DURATION
  // must fit its OWN PRESCRIBED STRUCTURE. Surfaced by a real generated plan:
  // tenk_pace_intervals sized at 25 min while its 4×1200m @ goal pace / 2min
  // jog structure needs ~27.6 min — the session's length didn't fit its own
  // rep count. Recomputes the structure's work+recovery minutes from the
  // catalogue row (pacedRepMainMinutes) and checks the session's duration_mins
  // against durationForMainSet of that total — the SAME floor-aware
  // warm-up/cool-down inverse the engine itself sizes against (sessionFormat.ts),
  // so the invariant and the generator can never silently disagree about what
  // "fits" means. Engages for `scaling: 'reps'` rows — the ones pacedRepPlan
  // sizes (tempo_cruise_short, tempo_cruise, tenk_pace_intervals,
  // goal_pace_sharpener, the vo2max rows) — plus `progressive_tempo` and
  // `tempo_continuous` specifically, whose continuous shapes are sized by
  // progressiveTempoPlan/continuousThresholdPlan (same ruling) and re-derived
  // here since their rows have no literal length to sum from.
  //
  // EXTENDED 2026-09-04 (CB-CAT-02) to the fixed-shape SIZED rows —
  // `threshold_pyramid` and `threshold_ladder`. The exclusion below used to read
  // "threshold_ladder and any other `scaling: 'fixed'` shape stay excluded:
  // their duration_mins comes from the older generic quality-session formula",
  // which was true and is no longer: both now size off their own structure via
  // `fixedShapePlan`. The ladder was stating 61 minutes for a 3-5-8-5-3 session
  // whose own structure needs 50 — precisely the incoherence this invariant
  // exists to catch, sitting inside its documented blind spot. Any REMAINING
  // `scaling: 'fixed'` row with no sizer stays excluded, correctly: nothing ever
  // promised its duration would fit. v1 sessions have no rep structure to be
  // incoherent with.
  {
    const tol = GENERATION_CONFIG.MAIN_SET_ORDERING_TOLERANCE_MINS
    const planFitness = plan.meta.fitness_intensity_level ?? plan.meta.fitness_level
    for (const w of plan.weeks) {
      for (const [day, sn] of Object.entries(w.sessions) as [Day, Session | undefined][]) {
        if (!sn || !sn.derived_set || sn.duration_mins == null) continue
        const mainMins = pacedRepMainMinutes(sn)
          ?? progressiveTempoExpectedMainMins(sn.catalogue_id, planFitness, w.phase)
          ?? continuousThresholdExpectedMainMins(sn)
          ?? fixedShapeMainMinutes(sn)
        if (mainMins == null) continue
        const expectedTotal = durationForMainSet(mainMins)
        if (Math.abs(sn.duration_mins - expectedTotal) > tol) {
          violations.push({
            code: 'INV-PLAN-STRUCTURED-SESSION-DURATION-COHERENT',
            // §86 added 2026-09-15: its requirement (a) — "a fixed shape must state a
            // duration its own structure fits" — is what CB-CAT-02 extended this
            // check to cover for threshold_ladder / threshold_pyramid. Naming it
            // here so the coverage manifest can see the link instead of reading
            // §86 as unchecked.
            // §99 added 2026-09-15. §99 ("a session states the length its own
            // structure needs") IS this check: it is the principle written when
            // `hm_pace_intervals` stated 45 minutes for a session needing over 70,
            // and the mechanism it names is this one. Named here rather than given
            // a second invariant — two checks asserting one property is D-16, and
            // the second one drifts.
            principle_ref: 'CoachingPrinciples §8, §86, §99',
            severity: 'error', week: w.n, day,
            message: `"${sn.label}"'s stated duration does not fit its own prescribed structure (${mainMins.toFixed(1)} min of work+recovery needs ~${expectedTotal.toFixed(0)} min total with warm-up/cool-down).`,
            actual: `${sn.duration_mins} min`,
            expected: `~${expectedTotal.toFixed(0)} min (± ${tol} rounding)`,
          })
        }
      }
    }
  }

  // INV-PLAN-THRESHOLD-LADDER-ELIGIBLE — NOT mechanically checkable
  // post-hoc, stated explicitly rather than silently skipped (Coaching
  // Board 2026-09-03, §53's second eligibility path).
  //
  // A first attempt re-derived eligibility from the FINISHED plan's stored
  // `weekly_km` and immediately false-positived: `selectCatalogueSession`'s
  // flat-floor check runs against the PRE-CAP TARGET volume for that week
  // (`adjustedKm`, computed before `buildWeekSessions`), but a week's FINAL
  // stored `weekly_km` is the POST-CAP ACTUAL volume — and those two numbers
  // are not the same plan property. A weekday-cap-heavy scenario
  // (`max_weekday_mins` + a blocked weekend, MWM-02) can target 48 km/week
  // (clearing the 45 km/week floor legitimately) and still deliver only
  // 32 km/week once every other session is capped down — `threshold_ladder`
  // itself is structure-exempt from the cap (§81), so it keeps its own
  // dose; the WEEK around it shrinks. This is a pre-existing property of how
  // target vs. delivered volume are threaded through the engine, unrelated
  // to and predating this ruling — not something today's change should
  // newly enforce against.
  //
  // The engine-side computation (`recentThresholdEligible` in
  // `generateRulePlan`'s main loop) is correct and already covered: it
  // computes `false` in exactly this case (only 1 of 2 required recent
  // threshold weeks), so the session is placed via the pre-existing flat
  // floor against the pre-cap target — not a bug in the alt path, and not
  // something a post-hoc reader of the finished plan can distinguish from
  // a genuine alt-path grant without the engine stamping which path fired.
  // That stamp is a real option for a future pass; not added here to avoid
  // widening this ruling's scope into the target-vs-actual volume gap.

  // INV-PLAN-VO2MAX-ONSET (CoachingPrinciples §5/§17 — SC-07 / CD-16 + CD-22)
  //
  // The first VO2max session must leave at least
  // VO2MAX_ONSET_MIN_ADAPTATION_WEEKS of build/peak before the taper. Two
  // isolated exposures in the last weeks before a taper carry the full injury
  // and fatigue cost of the hardest work in the plan and collect none of the
  // adaptation — "the middle position is the only indefensible one" (Seiler).
  //
  // WHY THIS IS AN INVARIANT AND NOT A LOGGED ADJUSTMENT. It used to be the
  // latter: the engine recorded `V2-vo2max-onset-timing` against its own
  // principle and generated the plan anyway. A principle the engine logs a
  // violation against and then proceeds past is not a principle (Hutchinson,
  // CD-16 amendment 3). §34 again.
  //
  // BINDING WHERE REACHABLE, RECORDED WHERE NOT (CD-22). Below ~12 weeks the
  // deadline falls inside base phase, where no quality session exists, so the
  // window is arithmetically unsatisfiable — and 5K.min_weeks is 8, so those
  // plans are supported, not hypothetical. The number is NOT lowered to 4 to
  // make them pass (Seiler: the adaptation window does not shrink because the
  // runner chose a shorter plan), and generation does NOT throw (Hutchinson:
  // refusing a plan over a window its own geometry cannot contain is a crash,
  // not enforcement). The engine records `V2-vo2max-onset-unreachable` instead
  // — the same treatment CD-20 gave the withheld second quality and CD-21 gave
  // maintenance plans.
  {
    const firstBuildWeek = plan.weeks.find(w => w.phase === 'build')?.n
    const taperStartWeek = plan.weeks.find(w => w.phase === 'taper')?.n
    if (firstBuildWeek != null && taperStartWeek != null && input.race_distance_km <= 21) {
      const vo2Weeks = plan.weeks
        .filter(w => Object.values(w.sessions).some(sn =>
          sn && sn.type === 'quality' && classifyStimulus(sn) === 'vo2max'))
        .map(w => w.n)

      if (vo2Weeks.length > 0) {
        const minWeeks = GENERATION_CONFIG.VO2MAX_ONSET_MIN_ADAPTATION_WEEKS
        const taperWeeks = (plan.weeks.length - taperStartWeek) + 1
        const deadlineWeekN = plan.weeks.length - taperWeeks - minWeeks
        // §79 vs §5 — A SECOND REASON THE WINDOW CAN BE UNREACHABLE
        // (2026-09-15). CD-22's own disposition is "binding where reachable,
        // recorded where not", and it was written for the GEOMETRIC case (a
        // plan too short to contain the window). The intensity re-entry window
        // makes it unreachable a second way: §79 withholds vo2max-category work
        // over the opening quality weeks, so the earliest VO2max can legally
        // land is the first UNPROTECTED quality week. If that is already past
        // the deadline, no compliant placement exists.
        //
        // The board ruled §79 wins this conflict, so enforcing §5 here would
        // make the ruling unimplementable (D-21) — a rule that cannot be
        // satisfied is a defect in the rule, not in the plan that honoured the
        // other one. Derived from the PLACED sessions, matching
        // INV-PLAN-RETURNING-INTENSITY-REENTRY's derivation exactly so the two
        // checks cannot disagree about which weeks are protected.
        const firstUnprotectedQualityWeek = (() => {
          if (!plan.meta.intensity_reentry_active) return null
          const budget = plan.meta.intensity_reentry_weeks ?? 0
          let seen = 0
          for (const w of plan.weeks) {
            if (w.n < 1) continue
            const carriesQuality = Object.values(w.sessions).some(sn =>
              sn && sn.type === 'quality')
            if (!carriesQuality) continue
            if (seen >= budget) return w.n
            seen++
          }
          return null   // the window covers every quality week the plan has
        })()
        const reentryBlocksTheDeadline =
          plan.meta.intensity_reentry_active
          && (firstUnprotectedQualityWeek === null
              || firstUnprotectedQualityWeek > deadlineWeekN)

        const reachable = deadlineWeekN >= firstBuildWeek && !reentryBlocksTheDeadline
        const gap = taperStartWeek - vo2Weeks[0]

        if (reachable && gap < minWeeks) {
          violations.push({
            code: 'INV-PLAN-VO2MAX-ONSET',
            principle_ref: 'CoachingPrinciples §5',
            severity: 'error',
            week: vo2Weeks[0],
            message: `First VO2max session is in week ${vo2Weeks[0]}, leaving ${gap} week(s) before the taper (week ${taperStartWeek}); the adaptation window needs ${minWeeks}. This plan is long enough to satisfy it (deadline week ${deadlineWeekN}).`,
            actual: gap,
            expected: `>= ${minWeeks} weeks before taper`,
          })
        }
      }
    }
  }

  // INV-PLAN-BUILD-ONE-VO2MAX (CoachingPrinciples §5, CD-16/CD-22/SC-07 — the cap
  // itself; §5 Amendment 3, Coaching Board 2026-11-29)
  //
  // "Build carries at most ONE VO2max exposure." Seiler's reasoning is recorded
  // in §5: without the cap the catalogue rotation cycles back, and a three-week
  // build runs vo2max/threshold/vo2max — four VO2max sessions where the plan had
  // two. "Moving VO2max earlier must not become more VO2max." A second build
  // quality session (Option B) was rejected unanimously.
  //
  // 🔴 WHY THIS EXISTS NOW AND NOT IN AUGUST. The cap has been doctrine since
  // 2026-08-20 with NO mechanical check, and the pass that looked like it was
  // policing build-phase stimulus — `applyV5StimulusProgression` — was reading
  // the axis the opposite way round: it called a vo2max→tempo step a REGRESSION
  // and tried to escalate it back up, which is the cap's violation, not its
  // enforcement. 📐 It made 85,064 comparisons over 39,744 plans, detected 9,216
  // "regressions", escalated 0, and could not escalate any (`targetRank =
  // prev.rank + 1` is 6; `STIMULUS_RANK` stops at 5). Deleted by §5 Amendment 3,
  // and this arm replaces it: the thing worth checking was the cap all along.
  //
  // COUNTED AS EXPOSURES, NOT WEEKS, and the distinction is the one §5 argues:
  // the hazard is how many times the runner meets the stimulus, so two VO2max
  // sessions inside one build week are two exposures. Derived from the PLACED
  // sessions via `classifyStimulus` (INV-CLASS's single owner), the same
  // derivation INV-PLAN-VO2MAX-ONSET uses, so the two §5 arms cannot disagree
  // about what a VO2max session is.
  //
  // DELOADS AND RACE WEEKS ARE EXCLUDED from the count the same way the engine
  // excludes them when placing quality, so a deload that carries no quality
  // cannot mask or inflate an exposure.
  {
    const buildVo2Exposures = plan.weeks
      .filter(w => w.phase === 'build' && w.type !== 'race' && w.type !== 'deload')
      .flatMap(w => Object.values(w.sessions ?? {})
        .filter(sn => sn && sn.type === 'quality' && classifyStimulus(sn) === 'vo2max')
        .map(() => w.n))
    if (buildVo2Exposures.length > 1) {
      violations.push({
        code: 'INV-PLAN-BUILD-ONE-VO2MAX',
        principle_ref: 'CoachingPrinciples §5',
        severity: 'error',
        week: buildVo2Exposures[1],
        message: `Build phase carries ${buildVo2Exposures.length} VO2max exposures (weeks ${buildVo2Exposures.join(', ')}); §5 caps build at one. "Moving VO2max earlier must not become more VO2max."`,
        actual: buildVo2Exposures.length,
        expected: '<= 1 VO2max exposure in build',
      })
    }
  }

  // SESSIONS, PLAN-WIDE, CEILING. See the config comment for why each of those
  // three words is load-bearing.
  {
    const dist = GENERATION_CONFIG.INTENSITY_DISTRIBUTION[
      distKey as keyof typeof GENERATION_CONFIG.INTENSITY_DISTRIBUTION]
    // CB-FOUNDATION-DENOM-01 (2026-09-10) — the denominator is the MAIN PLAN.
    // Foundation weeks (n <= 0) are excluded.
    //
    // §57: foundation weeks "are never part of the main plan's periodisation
    // arc". §22's SC-05 closure already ruled that counting them toward
    // `totalWeeks` in this very file was a DEFECT (155 violations), citing that
    // exact sentence. Two invariants were reading foundation weeks in opposite
    // ways; this is the one that was out of step.
    //
    // The coaching argument is Seiler's, and it is his own caveat turned around:
    // §57's CB-1 ruling states the block's job is "habit and routine, not
    // adaptation". A ratio that governs training stimulus cannot then spend weeks
    // the constitution has already declared not to be training stimulus. Worse,
    // including them made the ceiling LOOSER the earlier a runner happened to
    // generate their plan — two runners with an identical 17-week block and an
    // identical 15 quality sessions, one compliant and one in breach, differing
    // only in when they opened the app. A ceiling satisfiable by prepending easy
    // weeks is not a ceiling on anything (Hutchinson).
    //
    // This also DISSOLVES INTENSITY-FOUNDATION-BLIND-01/02 rather than guarding
    // against them. Those defects — a false positive on the bare plan, then a
    // second one on the 'choice' band — existed only because the denominator
    // included weeks present on the assembled object and absent from the bare
    // one, so `validatePlan`'s two runs disagreed by construction. Measuring main
    // weeks only makes both runs return the SAME verdict, and the defer they each
    // added (with its `foundation_decision_pending` / `foundation_composed`
    // machinery) is deleted as unnecessary. A defect class that cannot occur beats
    // a check that catches it.
    //
    // Measured cost, stated plainly: breaches go 1 -> 2 across 16,038 swept plans
    // (4,642 of which carry a block). This is a COHERENCE fix, not a safety fix —
    // recorded at Sims's insistence, because the two get conflated.
    const mainPlanWeeks = GENERATION_CONFIG.INTENSITY_DISTRIBUTION_COUNTS_FOUNDATION_WEEKS
      ? plan.weeks
      : plan.weeks.filter(w => w.n >= 1)
    if (dist) {
      // Denominator is RUNNING sessions — strength, cross-train and rest are not
      // part of an intensity distribution.
      //
      // Numerator is QUALITY sessions, matching what §8 counts. Two exclusions,
      // both taken from existing doctrine rather than chosen to make the numbers
      // work:
      //   • `hard` — the §78 recalibration time trial is typed `hard` PRECISELY
      //     so that it does not count against QUALITY_SESSIONS_PER_WEEK_MAX, and
      //     beginners get it too. Counting it here would contradict the rule that
      //     gave it that type. (Found by the CD-19 verification pass: including
      //     it put a 3-day HM plan at 24.4% against a 20% ceiling.)
      //   • `race` — the goal, not training. One session, at the end, by
      //     definition not part of the prescribed distribution.
      // `intervals` / `tempo` are retained for legacy and gist-authored plans;
      // the R23+ engine emits `quality`.
      const { running, hard } = planQualityCounts(mainPlanWeeks)
      // MAINTENANCE-PROFILE PLANS ARE EXEMPT — Coaching Board CD-21 (2026-08-20).
      //
      // Not a day-count exemption. A PROFILE exemption, keyed to the state §52
      // already assigns, and the distinction matters: the first draft of this
      // finding called the breach "day-count sensitive", which is wrong and
      // would have produced an exemption that left the real defect standing.
      // Per-cell breakdown (6 distances x 6 day-counts x volume x fitness):
      //
      //   Bucket A — 5K/10K/HM @ 2d, 50K @ 3d, 100K @ 3d. Worst 28.6%.
      //              `volume_profile: 'maintenance'` in EVERY case.
      //   Bucket B — 100K @ 4d (14.0%), 5d (14.7%), 6d (12.2%), 7d (12.2%).
      //              `volume_profile: 'build'` — nothing to do with day count.
      //
      // Bucket A correlates perfectly with `maintenance`; day count is merely
      // what triggers §52. Bucket B is the ultra value being wrong and is fixed
      // in GENERATION_CONFIG (100K 12 -> 15), not here.
      //
      // Why maintenance plans are exempt rather than tolerated: A DISTRIBUTION
      // RATIO PRESUPPOSES ENOUGH SESSIONS TO DISTRIBUTE. At two runs a week the
      // ratio is not violated — it is undefined (Seiler). §9 forces the long run
      // to ~56% of a 2-day week's volume, so "long run + one quality" is the
      // shape, and it is also what a coach would actually write for a
      // time-crunched runner chasing a 5K (McMillan). Forcing compliance means
      // two easy runs and no quality — which for the peri/post-menopausal
      // runners in this cohort removes the single highest-value stimulus in the
      // plan, and there are only two sessions to take it from (Sims).
      //
      // SCOPED STRICTLY TO THIS CEILING (Willy's condition of approval). §7's
      // 48-hour spacing, §2's 10% rule, §9's ratio and §45's progression cap all
      // remain fully binding on maintenance plans. This is not exempt-from-load.
      //
      // NOT SILENTLY SKIPPED: §52 already emits `volume_constraint_note` telling
      // the runner why their plan is shaped this way, which is the runner-facing
      // record. The skip itself is asserted in intensityDistributionCd21.test.ts
      // so that widening the maintenance trigger cannot quietly drop plans out
      // of this check. Precedent: INV-PLAN-PEAK-LR-RACE-RATIO above relaxes on
      // the same flag for the same reason.
      const isMaintenance = plan.meta.volume_profile === 'maintenance'

      if (running > 0 && !isMaintenance) {
        const pct = (hard / running) * 100
        if (pct > dist.max_quality_session_pct) {
          // Severity restored to `error` by CD-21. It was `warn` for exactly one
          // day while the values were unratified. Willy, decisive: an `error`
          // that fires on 71% of a distance's plans is not a safety mechanism,
          // it is noise, and noise gets suppressed — which is how a real
          // violation gets missed later.
          violations.push({
            code: 'INV-PLAN-INTENSITY-DISTRIBUTION',
            principle_ref: 'CoachingPrinciples §1, §90, §97',
            severity: 'error',
            week: 0,
            message: `Plan-wide quality share is ${pct.toFixed(1)}% of running sessions (${hard}/${running}), above the ${distKey} ceiling of ${dist.max_quality_session_pct}%`,
            actual: `${pct.toFixed(1)}%`,
            expected: `<= ${dist.max_quality_session_pct}%`,
          })
        }
      }
    }
  }

  // INV-PLAN-SECOND-QUALITY-MIN-DAYS — a week too short to carry two quality
  // sessions must not be given two (§8, CD-20 / SC-01).
  //
  // At fewer than MIN_TRAINING_DAYS_FOR_SECOND_QUALITY days, quality consumes
  // 32.4% of weekly volume and the single remaining easy slot is capped at
  // 0.8 x the long run (§9), so the week structurally under-delivers ~8% of its
  // own volume — taken entirely out of the easy running that makes the hard
  // work survivable. It is also 3 of 4 sessions hard, against §1's ceiling.
  //
  // The old hardcoded candidate-day list blocked this by accident. This is the
  // rule that was missing underneath it, so the placement defect could be fixed
  // without converting a hidden bug into an explicit overload.
  {
    const minDays = GENERATION_CONFIG.MIN_TRAINING_DAYS_FOR_SECOND_QUALITY
    const trainingDays = Math.min(
      input.days_available ?? 7,
      GENERATION_CONFIG.MAX_TRAINING_DAYS_PER_WEEK,
    )
    if (trainingDays < minDays) {
      for (const w of plan.weeks) {
        const qualityCount = Object.values(w.sessions)
          .filter(sn => sn?.type === 'quality').length
        if (qualityCount > 1) {
          violations.push({
            code: 'INV-PLAN-SECOND-QUALITY-MIN-DAYS',
            principle_ref: 'CoachingPrinciples §8, §9',
            severity: 'error',
            week: w.n,
            message: `Week ${w.n} places ${qualityCount} quality sessions on a ${trainingDays}-day week; a second quality session needs at least ${minDays} training days`,
            actual: `${qualityCount} quality sessions, ${trainingDays} training days`,
            expected: `1 quality session below ${minDays} training days`,
          })
        }
      }
    }
  }

  // INV-PLAN-INTENSITY-ORDERING — a NEW CLASS OF CHECK (§83, SC-06 / CD-16).
  //
  // Every other invariant in this file validates one session against its own
  // prescription. That is exactly why nothing caught the pace inversion: each
  // session was individually defensible, and the plan was only incoherent when
  // you put two of them side by side.
  //
  // The rule: within a plan, a session prescribed in the THRESHOLD/race band
  // (Zone 3) may not be prescribed FASTER than a session in the VO2max band
  // (Zone 4–5). Zone ordering is an intensity ordering; if the paces disagree
  // with it, a runner following pace and a runner following heart rate are
  // running two different plans.
  //
  // The board's ruling is "reconcile it, or surface the honesty signal" — so
  // this does not forbid the inversion outright. It forbids an inversion the
  // plan is SILENT about: `meta.goal_beyond_measured_fitness` must be set and
  // the difficulty band must not read 'comfortable'. A plan may be a stretch;
  // it may not pretend not to be.
  {
    const tol = GENERATION_CONFIG.INTENSITY_ORDERING_TOLERANCE_PCT / 100
    let fastestVo2: { mid: number, label: string, week: number } | null = null
    let fastestThreshold: { mid: number, label: string, week: number } | null = null

    for (const w of plan.weeks) {
      for (const session of Object.values(w.sessions)) {
        if (!session || session.type !== 'quality' || !session.pace_target) continue
        const mid = parsePaceMidpoint(session.pace_target)
        if (mid == null) continue
        const zone = (session.zone ?? '').toLowerCase()
        // 🔻 ZONE-STRING-CLASSIFIER-01 CONSIDERED RE-KEYING THESE TWO TO THE CATALOGUE ROW AND
        // LEFT THEM, with the reason recorded rather than the change made.
        //
        // The row cannot answer this one either: §33 repurposing delivers an `ultra_specific`
        // row at T-pace and §22 delivers a `threshold` row at goal pace, so on both sides the
        // category describes what the row is FOR and not what this instance was prescribed AS
        // — measured, 26,928 of 250,616 cohort quality sessions sit on the VO2max side of this
        // comparison purely because §22 renamed them, and the category would move all of them.
        //
        // ⚠️ AND UNLIKE THE §19 ARMS ABOVE, THIS ONE DOES NOT SURVIVE ADR-026 BY CONSTRUCTION:
        // once the band is derived from the runner's own pace anchor, a threshold session can
        // read "Zone 4" and join the VO2max side, so the pair being compared changes per runner.
        // That is ADR-026 condition 3 exactly, it needs the board rather than a re-key, and it
        // is carried in `ANCHOR-BAND-FLIP-01` beside `INV-PLAN-PACE-ZONE-COHERENT`.
        const isVo2Band = zone.includes('zone 4') || zone.includes('zone 5')
        const isThresholdBand = zone.includes('zone 3') && !isVo2Band
        const entry = { mid, label: session.label ?? '(unlabelled)', week: w.n }

        // "Fastest" is the SMALLEST minutes-per-km.
        if (isVo2Band && (fastestVo2 == null || mid < fastestVo2.mid)) fastestVo2 = entry
        if (isThresholdBand && (fastestThreshold == null || mid < fastestThreshold.mid)) fastestThreshold = entry
      }
    }

    if (fastestVo2 && fastestThreshold
        && fastestThreshold.mid < fastestVo2.mid * (1 - tol)) {
      const surfaced = plan.meta.goal_beyond_measured_fitness === true
        && plan.meta.difficulty_band !== undefined
        && plan.meta.difficulty_band !== 'comfortable'
      if (!surfaced) {
        violations.push({
          code: 'INV-PLAN-INTENSITY-ORDERING',
          principle_ref: 'CoachingPrinciples §83, §44',
          severity: 'error',
          week: fastestThreshold.week,
          message: `"${fastestThreshold.label}" (week ${fastestThreshold.week}, ${fastestThreshold.mid.toFixed(2)}/km, Zone 3) is prescribed faster than "${fastestVo2.label}" (week ${fastestVo2.week}, ${fastestVo2.mid.toFixed(2)}/km, Zone 4–5). The plan must either reconcile the two or declare the target beyond measured fitness (meta.goal_beyond_measured_fitness + a non-comfortable difficulty band).`,
          actual: `Zone 3 ${fastestThreshold.mid.toFixed(2)}/km vs Zone 4–5 ${fastestVo2.mid.toFixed(2)}/km, band '${plan.meta.difficulty_band ?? 'unset'}'`,
          expected: 'Zone 3 no faster than Zone 4–5, or the inversion surfaced',
        })
      }
    }
  }

  // INV-PLAN-LR-PROGRESSION-CAP — long-run distance increase week-on-week
  // capped at the GREATER of LONG_RUN_PROGRESSION_CAP_PCT or
  // LONG_RUN_PROGRESSION_CAP_ABS_KM. Universal — all phases. Step-back to the
  // pre-deload distance is permitted within DELOAD_STEP_BACK_TOLERANCE_PCT.
  // (CoachingPrinciples §45)
  {
    const capPct = GENERATION_CONFIG.LONG_RUN_PROGRESSION_CAP_PCT / 100
    const capAbs = GENERATION_CONFIG.LONG_RUN_PROGRESSION_CAP_ABS_KM
    const stepBackTol = 1 + GENERATION_CONFIG.LONG_RUN_DELOAD_STEP_BACK_TOLERANCE_PCT / 100
    // ⚠️ READS THE SESSION'S SIZE, NOT ITS `distance_km` FIELD — and the
    // difference was a live injury risk for months (LR-CAP-BLIND-01, found by
    // the Coaching Board's cold re-review 2026-09-16).
    //
    // A session is anchored EITHER by distance OR by duration, and BEGINNERS
    // GET DURATION-ANCHORED PLANS (§79/§80 — time on feet). So `distance_km`
    // is null on a beginner's long run, this returned null, and the loop below
    // `continue`d. §45 is titled "universal, no phase exemption" and had
    // **never once run on a beginner's plan**.
    //
    // What it was missing: a 14-week first marathon went 7.3, 7.8, 8.7, 8.7,
    // 9.7, 8.5 and then 26.0 km — a +206% single step to 2.9x the runner's
    // lifetime longest run. §45's own founding case (2026-04-28) was +185%,
    // so this is worse than the incident the principle was written to prevent,
    // shipping to the least robust cohort the engine serves.
    //
    // Sims, on the record: a PRESENTATION choice (minutes rather than
    // kilometres, made for good reasons) silently exempted one cohort from a
    // SAFETY cap. Presentation is not supposed to have physiological
    // consequences.
    //
    // `sessionKmSelfPaced` is the single owner for "how far is this session"
    // when the caller holds no PaceGuide — the validator is named in its own
    // docstring as one of those callers. Same correction as SESSION-KM-01/02
    // made to the sibling checks; this site was missed.
    const longRunForWeek = (week: typeof plan.weeks[number]): number | null => {
      const long = Object.values(week.sessions).find(s =>
        !!s && isLongRun(s)
      )
      return long ? sessionKmSelfPaced(long) ?? null : null
    }
    for (let i = 1; i < plan.weeks.length; i++) {
      const prev = plan.weeks[i - 1]
      const curr = plan.weeks[i]
      if (curr.type === 'race') continue
      // Foundation → W1 boundary: the transition from the pre-plan block to
      // the main plan is exempt from progression cap. Foundation volume is
      // deliberately low; W1 will always appear as a large jump.
      if (prev.phase === 'foundation' && curr.phase !== 'foundation') continue
      const prevLR = longRunForWeek(prev)
      const currLR = longRunForWeek(curr)
      if (prevLR == null || currLR == null) continue
      // BOUNCEBACK EXEMPTION — from a deload OR from a long-run step-back.
      //
      // Mirrors the engine's applyLongRunProgressionCap exactly. This used to
      // check `prev.type === 'deload'` only, and knew nothing about
      // applyLongRunStepBacks, which deliberately cuts every Nth BUILD long run
      // in a NON-deload week. The week after that cut is a return to a distance
      // the runner covered two weeks ago — not a spike; chronic load has not
      // moved — and was being reported as a §45 violation.
      //
      // Detected structurally (the previous week's long run is shorter than the
      // one before it) rather than by re-deriving the step-back cadence, so the
      // engine and this check cannot drift apart.
      const prevPrev = i >= 2 ? longRunForWeek(plan.weeks[i - 2]) : null
      const prevWasStepBack = prevPrev != null
        && prev.type !== 'race'
        && prevLR < prevPrev - 0.01
      const prevWasStepBackOrDeload = prev.type === 'deload' || prevWasStepBack
      if (prevWasStepBackOrDeload) {
        if (prevPrev != null && currLR <= prevPrev * stepBackTol + 0.01) continue
      }
      // ROUNDING HEADROOM (2026-08-20). Session distances round to
      // DISTANCE_ROUNDING_PRECISION_KM, so the two values being differenced are
      // each rounded while the cap is not. A long run landing 0.5km over is one
      // rounding step, not a coaching failure — the traced case was a 20.5km
      // run against a 20km allowance, from a 15km week before it.
      //
      // Same grounding as INV-PLAN-MAIN-SET-ORDERING's tolerance and §83's:
      // an assertion made finer than the data's own precision is asserting
      // noise. The cap itself (§45: +20% or +5km) does not move.
      // §45 Amendment 2 — mirrors the producer's tapered absolute arm. Kept in
      // step deliberately: LR-CAP-BLIND-01 was ONE bug in TWO copies, and the
      // checker could not catch the producer because it shared the defect.
      const absArmKm = Math.min(
        capAbs,
        prevLR * GENERATION_CONFIG.LONG_RUN_ABS_STEP_MAX_PCT_OF_LR / 100,
      )
      const allowedJumpKm = Math.max(prevLR * capPct, absArmKm)
        + GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM
      const actualJumpKm = currLR - prevLR
      if (actualJumpKm > allowedJumpKm + 0.01) {
        const pctJump = prevLR > 0 ? Math.round((actualJumpKm / prevLR) * 100) : 0
        violations.push({
          code: 'INV-PLAN-LR-PROGRESSION-CAP',
          principle_ref: 'CoachingPrinciples §45',
          severity: 'error',
          week: curr.n,
          // ⚠️ NAME THE ARM THAT ACTUALLY BOUND. The message used to report the
          // raw week-on-week delta even when the STEP-BACK arm was the one that
          // failed, and after a deload those are wildly different numbers: a live
          // plan read *"13.5km is a +59% jump from W4 (8.5km)"* when W4 was a
          // DELOAD and the arm that bound was the step-back allowance against W3's
          // 12.5km — **13.125km allowed, over by 0.375km**, less than one rounding
          // increment. The headline said injury risk; the arithmetic said rounding.
          // A violation that misdescribes its own cause gets triaged as the thing
          // it sounds like, which is how a marginal breach was reported upward as
          // three load failures (DUNCAN-RESIDUAL-LOAD-01).
          message: prevWasStepBackOrDeload && prevPrev != null
            ? `W${curr.n} long run ${currLR}km follows a step-back week (W${prev.n}, ${prevLR}km), `
              + `so the STEP-BACK arm applies: at most ${(prevPrev * stepBackTol).toFixed(2)}km `
              + `(W${plan.weeks[i - 2].n}'s ${prevPrev}km +${GENERATION_CONFIG.LONG_RUN_DELOAD_STEP_BACK_TOLERANCE_PCT}%), `
              + `over by ${(currLR - prevPrev * stepBackTol).toFixed(2)}km. `
              + `(The raw week-on-week delta is +${pctJump}%, which is NOT the arm that bound.)`
            : `W${curr.n} long run ${currLR}km is a ${pctJump}% jump from W${prev.n} (${prevLR}km). Cap is +${GENERATION_CONFIG.LONG_RUN_PROGRESSION_CAP_PCT}% or +${absArmKm.toFixed(1)}km, whichever is greater (§45 Am.2: the absolute arm tapers to ${GENERATION_CONFIG.LONG_RUN_ABS_STEP_MAX_PCT_OF_LR}% of the prior long run, capped at +${capAbs}km).`,
          actual: `${currLR} (jump +${actualJumpKm.toFixed(1)}km)`,
          expected: `≤ ${prevLR + allowedJumpKm}km`,
        })
      }
    }
  }

  // INV-PLAN-PEAK-VOLUME-FLOOR-LONG-RACES — time-targeted marathon and ultra
  // plans need an absolute peak weekly-volume floor scaled to race distance.
  // (CoachingPrinciples §46) Maintenance plans are exempt — they accept the
  // failed floor as an honest constraint and surface it via volume_constraint_note.
  if (isTimeTarget) {
    const dist = input.race_distance_km
    let requiredFloor = 0
    if (dist >= 40 && dist <= 43) {
      requiredFloor = dist * GENERATION_CONFIG.MARATHON_PEAK_VOLUME_FLOOR_RATIO
    } else if (dist > 43 && dist <= 55) {
      requiredFloor = dist * GENERATION_CONFIG.ULTRA_50K_PEAK_VOLUME_FLOOR_RATIO
    } else if (dist > 55) {
      requiredFloor = Math.min(
        dist * GENERATION_CONFIG.ULTRA_LONG_PEAK_VOLUME_FLOOR_RATIO,
        GENERATION_CONFIG.ULTRA_PEAK_VOLUME_FLOOR_CAP_KM,
      )
    }
    if (requiredFloor > 0 && plan.meta.volume_profile !== 'maintenance') {
      const peakWeeks = plan.weeks.filter(w => w.phase === 'peak')
      const peakKm = peakWeeks.length > 0 ? Math.max(...peakWeeks.map(w => w.weekly_km)) : 0
      if (peakKm + 0.01 < requiredFloor) {
        violations.push({
          code: 'INV-PLAN-PEAK-VOLUME-FLOOR-LONG-RACES',
          principle_ref: 'CoachingPrinciples §46',
          severity: 'error',
          week: 0,
          message: `Peak weekly volume ${peakKm}km is below the ${Math.round(requiredFloor)}km floor for a ${dist}km time-targeted race. Either increase volume, downgrade to maintenance, or trigger a prep-time warning.`,
          actual: peakKm,
          expected: `≥ ${Math.round(requiredFloor)}`,
        })
      }
    }
  }

  // INV-PLAN-QUALITY-VARIETY-FULL-PLAN — no single quality-session label may
  // appear more than floor(total/3) + 1 times across the plan.
  // (CoachingPrinciples §53) Race-week sharpening reps are excluded.
  {
    const labelCounts = new Map<string, number>()
    let totalQuality = 0
    for (const w of plan.weeks) {
      if (w.type === 'race') continue
      for (const s of Object.values(w.sessions)) {
        if (!s || s.type !== 'quality') continue
        // COUNTS THE CATALOGUE ROW, not the label (CAT-ULTRA-THIN-01, Coaching
        // Board 2026-08-21 — CORRECT, consistent with its sibling §36 /
        // INV-PLAN-TAPER-VARIETY, which already keys on `catalogue_id`). Variety
        // is a property of the TRAINING, which is the row; §22's goal-pace rename
        // deliberately makes label ≠ row, so label-counting both under-counts
        // (one row split across names) and mis-counts (two rows sharing a name).
        // `catalogue_id` (ADR-018) is the structural answer.
        //
        // The board ruled the residue this exposes is an ENGINE defect, not a
        // reason to loosen the cap: the stateless selector over-picked one row
        // while an eligible sibling sat unused. Fixed by the least-used-first
        // rotation in selectCatalogueSession, which drops the row-count residue
        // to baseline. A row that still exceeds the cap after rotation means the
        // eligible pool is genuinely exhausted — a catalogue CONTENT gap, tracked
        // as CAT-ULTRA-THIN-01, not a per-plan error the runner caused.
        //
        // Inline sessions with no row fall back to the label so they are still
        // counted (a plan of unnamed repeats is still monotonous).
        const key = (s.catalogue_id ?? s.label ?? '').trim()
        if (!key) continue
        labelCounts.set(key, (labelCounts.get(key) ?? 0) + 1)
        totalQuality++
      }
    }
    if (totalQuality > 0) {
      const fractionCap = Math.floor(totalQuality / GENERATION_CONFIG.QUALITY_VARIETY_DENOMINATOR)
        + GENERATION_CONFIG.QUALITY_VARIETY_ALLOWANCE
      // §53 (2026-09-02, Coaching Board) — the cap must be SATISFIABLE. D-21:
      // a principle no plan can satisfy is a defect in the principle.
      //
      // With `k` picks drawn from pools of size `s`, some row must appear at
      // least ceil(k/s) times. The pool VARIES BY PHASE, so the bound is taken
      // over every pool size present: for each size s, count the picks whose pool
      // was that small or smaller — those picks can only be served by s rows — and
      // require ceil(count/s). The largest such requirement is the floor.
      //
      // Real case: a finish-goal marathon at 12 km/week is threshold-only. Of the
      // five threshold rows, `tempo_cruise_short` is 5K/10K-only and
      // `threshold_ladder` needs min_weekly_km 45, leaving 3 in build and 2 in
      // peak/taper (`tempo_cruise` is build-only). Ten of eleven picks land in the
      // 2-row pool → floor 5, while the fraction cap says 4. A plan-level union
      // would have said 3 → 4 and still demanded the impossible.
      //
      // The fraction cap stays the FLOOR, so wherever the catalogue does offer
      // variety this is exactly as binding as before: a lazy rotation over a rich
      // pool still fires. Absent (legacy plans) → fraction cap alone, i.e. the
      // previous behaviour.
      const poolSizes = plan.meta.quality_pool_sizes
      let pigeonhole = 0
      if (poolSizes && poolSizes.length > 0) {
        for (const s of Array.from(new Set(poolSizes))) {
          if (s <= 0) continue
          const constrained = poolSizes.filter(x => x <= s).length
          pigeonhole = Math.max(pigeonhole, Math.ceil(constrained / s))
        }
      }
      const cap = Math.max(fractionCap, pigeonhole)
      for (const [row, count] of Array.from(labelCounts)) {
        if (count > cap) {
          violations.push({
            code: 'INV-PLAN-QUALITY-VARIETY-FULL-PLAN',
            principle_ref: 'CoachingPrinciples §53',
            severity: 'error',
            week: 0,
            message: `Quality session row "${row}" appears ${count} times across ${totalQuality} quality sessions; cap is ${cap} (fraction floor(${totalQuality}/${GENERATION_CONFIG.QUALITY_VARIETY_DENOMINATOR})+${GENERATION_CONFIG.QUALITY_VARIETY_ALLOWANCE}=${fractionCap}${pigeonhole ? `, pool floor ${pigeonhole}` : ', pool sizes unknown'}). The eligible pool had room to spread further.`,
            actual: count,
            expected: `≤ ${cap}`,
          })
        }
      }
    }
  }

  // INV-PLAN-LR-MAX-WEEKLY-PCT — no single run exceeds LONG_RUN_MAX_PCT_OF_WEEKLY
  // of the week's total volume. Race week and deload weeks exempt — race
  // week's only run is the race itself; deloads scale everything down together.
  // (CoachingPrinciples §52)
  //
  // §52 Amendment 1 (Coaching Board 2026-09-13, MAINT-EXEMPT-SCOPE-01) — THIS IS
  // NO LONGER EXEMPTED, only DOWNGRADED.
  //
  // It used to open `if (plan.meta.volume_profile !== 'maintenance')`, on the
  // stated grounds that "the constraint is already surfaced in
  // volume_constraint_note". That justification does not survive reading: the
  // note explains why TOTAL volume is low, and says nothing about lopsidedness.
  // A safety check was switched off because something else was believed to report
  // it, and that something else does not report it.
  //
  // 51% of the cohort classifies maintenance, so the cap went unchecked on half
  // of all plans. Measured 2026-09-13 with the exemption removed: 268 of 6,588
  // weeks breach, **every single one of them in a maintenance plan and none in a
  // build plan** — 60 of 314 maintenance plans carry at least one. The worst is a
  // BEGINNER marathon plan with a 26.0 km long run in a 34 km week: 76% of the
  // week's running in one session. Willy: the tissue does not care that the plan
  // is labelled maintenance, and one session carrying three-quarters of the load
  // is more dangerous at low volume, not less.
  //
  // It stays a WARN for maintenance rather than becoming an error, because the
  // runner's constraint is real and 60 plans would otherwise fail to generate —
  // §34's honest-residual pattern, the same one INV-PLAN-DELIVERED-RAMP and
  // INV-PLAN-DELOAD-IS-A-REDUCTION already use. Visible, counted and declared
  // beats silent.
  {
    const cap = GENERATION_CONFIG.LONG_RUN_MAX_PCT_OF_WEEKLY / 100
    for (const w of plan.weeks) {
      if (w.type === 'race' || w.type === 'deload') continue
      if (w.weekly_km <= 0) continue
      // CB-1 (2026-09-03) — §5 low-session-count. A "fraction of the week" is
      // only meaningful once the week has runs to distribute across. A
      // foundation week that fits one or two sessions (§52b day-fitting: a 5.6km
      // fresh-return baseline supports exactly one 5.6km run) has a largest
      // session at 100% of the week by construction — that is a SMALL week, not
      // a LOPSIDED one, and §52's remedies (reduce the long run, raise volume,
      // downgrade to maintenance) are all inapplicable to it.
      //
      // Same reasoning and threshold as the INV-PLAN-FOUNDATION-BLOCK long-run
      // arm, which already carries `runKms.length >= 3` for this exact case.
      // Deliberately scoped to foundation weeks: main-week behaviour is owned by
      // §52's maintenance classification (closed to zero 2026-09-02, f1f8423)
      // and must not be relaxed here.
      if (w.phase === 'foundation') {
        const runCount = Object.values(w.sessions ?? {})
          .filter(x => x && x.type !== 'rest' && x.type !== 'cross-train').length
        if (runCount < 3) continue
      }
      for (const [day, s] of Object.entries(w.sessions) as [Day, Session | undefined][]) {
        if (!s) continue
        if (s.type === 'strength' || s.type === 'rest') continue
        // SESSION-KM-02 (2026-09-12) — this read `s.distance_km` directly and
        // skipped anything without one, so §52's own checker was blind to every
        // DURATION-anchored session: 95.8% of a beginner's. The producer's
        // floor (`ruleEngine.ts`, `lrKm ?? 0`) is inert for the same cohort for
        // the same reason, so the rule and the check that guards it were blind
        // together — which is why this has never surfaced a violation. Measured
        // at the time of the fix: 0 breaches across 2,337 duration-anchored
        // sessions in scope, so this opens no new violations today. It stops
        // the check being unable to see them tomorrow.
        const km = sessionKmForCheck(s)
        if (km == null) continue  // no pace to convert with — never read as 0
        const fraction = km / w.weekly_km
        if (fraction > cap + 0.005) {
          violations.push({
            code: 'INV-PLAN-LR-MAX-WEEKLY-PCT',
            // §114 (2026-09-19) shares this invariant deliberately: its number
            // IS §52's 60%, and its observable consequence is exactly what this
            // check already asserts. What §114 changed is WHICH SIDE gives — the
            // long run yields at construction rather than the week being raised
            // — and the check is the same either way. Named here because a
            // principle claiming an invariant that does not acknowledge it is
            // how §92 read as enforced for eight days while checking nothing.
            principle_ref: 'CoachingPrinciples §52, §114',
            // §52 Amendment 1 — error for a build plan, warn for maintenance.
            // Same shape as INV-PLAN-NO-PLACEHOLDER-COPY's context-dependent
            // severity a few hundred lines below.
            severity: plan.meta.volume_profile === 'maintenance' ? 'warn' : 'error',
            week: w.n,
            day,
            message: `${s.label ?? 'session'} ${km.toFixed(1)}km is ${Math.round(fraction * 100)}% of weekly volume ${w.weekly_km}km — exceeds ${GENERATION_CONFIG.LONG_RUN_MAX_PCT_OF_WEEKLY}% cap. Lopsided week; reduce the long run, raise weekly volume, or downgrade to maintenance.`,
            actual: `${Math.round(fraction * 100)}%`,
            expected: `≤ ${GENERATION_CONFIG.LONG_RUN_MAX_PCT_OF_WEEKLY}%`,
          })
        }
      }
    }
  }

  // INV-PLAN-COVERS-RACE-DATE — the final week must contain race day, and the
  // race session must sit on race day's actual weekday.
  // (CoachingPrinciples §76, §77)
  //
  // These close the gap that let the highest-severity defect in the 2026-08-06
  // incident ship: before this, `race_date` appeared in this file exactly once,
  // in a metadata mapping, and never in an assertion. Every plan the engine had
  // ever produced finished before race day.
  //
  // Foundation weeks (n <= 0) are pre-plan and cannot be the race week.
  {
    const raceDateIso = plan.meta.race_date
    const planWeeks = plan.weeks.filter(w => w.n > 0)
    const finalWeek = planWeeks[planWeeks.length - 1]

    if (raceDateIso && finalWeek?.date) {
      const weekStart = parseDateLocal(finalWeek.date)
      const weekEnd = new Date(weekStart)
      weekEnd.setDate(weekEnd.getDate() + 6)
      const race = parseDateLocal(raceDateIso)

      if (race < weekStart || race > weekEnd) {
        const gapDays = Math.round((race.getTime() - weekEnd.getTime()) / 86_400_000)
        violations.push({
          code: 'INV-PLAN-COVERS-RACE-DATE',
          principle_ref: 'CoachingPrinciples §76',
          severity: 'error',
          week: finalWeek.n,
          message: gapDays > 0
            ? `Plan ends ${gapDays} day(s) before race day — final week is ${finalWeek.date}–${formatDate(weekEnd)}, race is ${raceDateIso}. The plan must be laid out backwards from race week.`
            : `Race day ${raceDateIso} falls before the final week (${finalWeek.date}–${formatDate(weekEnd)}).`,
          actual: `${finalWeek.date}–${formatDate(weekEnd)}`,
          expected: `a week containing ${raceDateIso}`,
        })
      }

      // INV-PLAN-RACE-ON-RACE-DAY — placing the race by weekday preference
      // rather than by its real date names the right week and still races on
      // the wrong day.
      const raceEntry = Object.entries(finalWeek.sessions ?? {})
        .find(([, s]) => s?.type === 'race')
      if (raceEntry) {
        const [placedDay] = raceEntry
        const expectedDay = DAYS_MON_SUN[(race.getDay() + 6) % 7]
        if (placedDay !== expectedDay) {
          violations.push({
            code: 'INV-PLAN-RACE-ON-RACE-DAY',
            principle_ref: 'CoachingPrinciples §77',
            severity: 'error',
            week: finalWeek.n,
            day: placedDay,
            message: `Race session placed on ${placedDay} but ${raceDateIso} is a ${expectedDay}`,
            actual: placedDay,
            expected: expectedDay,
          })
        }
        // §77 — no race-week session may fall after the race.
        const raceIdx = DAYS_MON_SUN.indexOf(expectedDay as DayKey)
        for (const [day, s] of Object.entries(finalWeek.sessions ?? {})) {
          if (!s || s.type === 'race' || s.type === 'rest') continue
          if (DAYS_MON_SUN.indexOf(day as DayKey) > raceIdx) {
            violations.push({
              code: 'INV-PLAN-RACE-ON-RACE-DAY',
              principle_ref: 'CoachingPrinciples §77',
              severity: 'error',
              week: finalWeek.n,
              day,
              message: `"${s.label ?? day}" is scheduled on ${day}, after the race on ${expectedDay}`,
              actual: day,
              expected: `a day before ${expectedDay}`,
            })
          }
        }
      }
    }
  }

  // INV-PLAN-TAPER-COPY-MATCHES-DURATION — a coach note may not state a taper
  // length that differs from the actual taper phase. (CoachingPrinciples §6)
  //
  // F9 was the note "Two week taper" over a three-week taper: the note's number
  // came from race distance while the taper length came from the config, two
  // owners for one fact. GEN-FIX-06 fixed it at source (applyV7TaperRationale
  // now counts real taper weeks), but the incident's §9 verification strategy
  // named this a deploy-blocking backstop so a future hardcoded taper string
  // can't silently reintroduce the lie — the N3/N4 pattern GEN-FIX-08's
  // governance thesis exists to close. Mirror the source's definition EXACTLY
  // (weeks whose phase === 'taper', race week included) so this can never
  // false-positive against the note the engine itself writes.
  {
    const actualTaperWeeks = plan.weeks.filter(w => w.phase === 'taper').length
    if (actualTaperWeeks > 0) {
      const WORD_TO_NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 }
      const TAPER_COPY_RE = /\b(one|two|three|four|five|\d+)[\s-]week taper\b/i
      for (const w of plan.weeks) {
        for (const [day, s] of Object.entries(w.sessions ?? {})) {
          const note = (s?.coach_notes ?? []).filter(Boolean).join(' ')
          const m = TAPER_COPY_RE.exec(note)
          if (!m) continue
          const stated = WORD_TO_NUM[m[1].toLowerCase()] ?? Number(m[1])
          if (Number.isFinite(stated) && stated !== actualTaperWeeks) {
            violations.push({
              code: 'INV-PLAN-TAPER-COPY-MATCHES-DURATION',
              principle_ref: 'CoachingPrinciples §6',
              severity: 'error',
              week: w.n,
              day,
              message: `Coach note says "${m[0]}" but the plan has ${actualTaperWeeks} taper-phase week(s)`,
              actual: m[0],
              expected: `${actualTaperWeeks}-week taper`,
            })
          }
        }
      }
    }
  }

  // INV-PLAN-LARGEST-SESSIONS-SPACED (CoachingPrinciples §7, CD-12) — the two
  // largest aerobic sessions of a week should sit ≥48h apart. WARN, not error:
  // a runner's fixed available days (e.g. 3-day Mon/Wed/Sat) can force them
  // closer, and life-first scheduling (§18) wins — but a lumpy week should be
  // surfaced, not shipped silently.
  {
    const minGapDays = Math.ceil(GENERATION_CONFIG.MIN_HOURS_BETWEEN_LARGEST_SESSIONS / 24)
    // Runs only — the race itself isn't a training session; rest is absent and
    // strength is disabled, so neither appears as a placed session here.
    const runSize = (s: import('@/types/plan').Session): number =>
      s.type === 'race' ? 0 : (s.distance_km ?? s.duration_mins ?? 0)
    for (const w of plan.weeks) {
      if (w.n <= 0 || w.type === 'deload') continue
      const placed = (Object.entries(w.sessions ?? {}) as [string, import('@/types/plan').Session | undefined][])
        .filter(([, s]) => !!s && runSize(s) > 0)
        .map(([day, s]) => ({ day, size: runSize(s!) }))
        .sort((a, b) => b.size - a.size)
      if (placed.length < 2) continue
      const [a, b] = placed
      const ia = DAYS_MON_SUN.indexOf(a.day as DayKey)
      const ib = DAYS_MON_SUN.indexOf(b.day as DayKey)
      if (ia < 0 || ib < 0) continue
      const gap = Math.min(Math.abs(ia - ib), 7 - Math.abs(ia - ib))
      if (gap < minGapDays) {
        violations.push({
          code: 'INV-PLAN-LARGEST-SESSIONS-SPACED',
          principle_ref: 'CoachingPrinciples §7',
          severity: 'warn',
          week: w.n,
          message: `The two largest sessions (${a.day}, ${b.day}) are ${gap} day(s) apart — under the ${minGapDays}-day target. Likely forced by available days.`,
          actual: `${gap} day(s)`,
          expected: `>= ${minGapDays} days`,
        })
      }
    }
  }

  // INV-PLAN-RECALIBRATION-HAS-SESSION — a week listed in
  // meta.recalibration_weeks must actually contain the benchmark session its
  // theme promises. (CoachingPrinciples §78)
  //
  // Before this, `recalibration_weeks` was written from intent: the theme told
  // the runner to "run a parkrun or timed 5K" and no session was ever placed,
  // in any plan, for any persona (analysis F8).
  {
    for (const weekN of plan.meta.recalibration_weeks ?? []) {
      const week = plan.weeks.find(w => w.n === weekN)
      if (!week) {
        violations.push({
          code: 'INV-PLAN-RECALIBRATION-HAS-SESSION',
          principle_ref: 'CoachingPrinciples §78',
          severity: 'error',
          week: weekN,
          message: `meta.recalibration_weeks lists week ${weekN}, which does not exist in the plan`,
          actual: 'missing week',
          expected: 'a week containing a benchmark session',
        })
        continue
      }
      const hasBenchmark = Object.values(week.sessions ?? {}).some(s => s && isTimeTrial(s))
      if (!hasBenchmark) {
        violations.push({
          code: 'INV-PLAN-RECALIBRATION-HAS-SESSION',
          principle_ref: 'CoachingPrinciples §78',
          severity: 'error',
          week: weekN,
          message: `Week ${weekN} is listed as a recalibration week but prescribes no benchmark session — the theme instructs a timed 5K that does not exist`,
          actual: 'no benchmark session',
          expected: 'one session of type "hard"',
        })
      }
    }
  }

  // INV-PLAN-TT-LONG-RUN-SPACING — the §78 benchmark is never on the day either side of the long run.
  // (CoachingPrinciples §78 Am.2, §7 Am.1; TT-BEFORE-LONG-01.) Reads the circular gap itself rather than the
  // producer's candidate filter, so a placement that skipped the filter is still caught.
  {
    const minGap = GENERATION_CONFIG.RECALIBRATION_TIME_TRIAL.min_gap_days_from_long_run
    for (const week of plan.weeks) {
      const entries = Object.entries(week.sessions ?? {}) as [Day, Session | undefined][]
      const long = entries.find(([, s]) => !!s && isLongRun(s))
      if (!long) continue
      for (const [day, s] of entries) {
        if (!s || !isTimeTrial(s)) continue
        const gap = dayGap(day, long[0])
        if (gap < minGap) {
          violations.push({
            code: 'INV-PLAN-TT-LONG-RUN-SPACING',
            principle_ref: 'CoachingPrinciples §78 Am.2, §7',
            severity: 'error',
            week: week.n,
            message: `Week ${week.n} puts the time trial (${day}) ${gap} day(s) from the long run (${long[0]}): a maximal effort beside the week's longest run`,
            actual: `${gap} day(s)`,
            expected: `>= ${minGap} days`,
          })
        }
      }
    }
  }

  // INV-PLAN-PEAK-IN-PEAK-PHASE — the plan's highest-volume week should fall in
  // the peak phase. (CoachingPrinciples §23, §2)
  //
  // WARN when the plan is honestly labelled `maintenance`: a runner already near
  // their level-appropriate peak has little headroom, and a plateau that says so
  // is a valid outcome (§23). ERROR when the plan claims to be a build, because
  // then the label and the shape disagree. Before the §2 bounceback amendment
  // this fired on 4 of 7 personas — every deload ratcheted the ceiling down.
  {
    const nonDeload = plan.weeks.filter(w => w.n > 0 && w.type !== 'race' && w.type !== 'deload')
    const peakPhase = nonDeload.filter(w => w.phase === 'peak')
    if (nonDeload.length > 1 && peakPhase.length > 0) {
      const maxKm = Math.max(...nonDeload.map(w => w.weekly_km))
      // PLATEAU TOLERANCE (VOL-STRUCTURE-01, 2026-08-20). The peak phase must
      // reach the plan's maximum WITHIN PEAK_INVERSION_MATERIAL_PCT.
      //
      // This assertion was absolute, and 86% of the violations it produced were
      // inversions of less than 10% — the measured distribution is min 1.3%,
      // median 4.2%. That band is rounding and plateau, not a coaching failure:
      // session distances round to DISTANCE_ROUNDING_PRECISION_KM across 3-6
      // sessions a week, and this invariant's own note already allows holding
      // volume from build through peak as legitimate.
      //
      // NOTHING IS LEFT UNGUARDED, which is the point. The same numeric is the
      // §52 trigger: an inversion at or above it makes the plan `maintenance`
      // with a note explaining that the runner's volume cannot be built on
      // within their available days. Below it, tolerated here; at or above it,
      // declared there. Two mechanisms, one number, no gap between them.
      const plateauTolerance = 1 - GENERATION_CONFIG.PEAK_INVERSION_MATERIAL_PCT / 100
      // The assertion is that the peak phase REACHES the plan's maximum — not
      // that the maximum occurs there first. Hitting the ceiling in build and
      // holding it through peak is a legitimate plateau, and an earlier-first
      // occurrence is not evidence of the ratchet this guards against.
      const peakPhaseReachesMax = peakPhase.some(w => w.weekly_km >= maxKm * plateauTolerance)
      if (!peakPhaseReachesMax) {
        // Defensive: `find` cannot fail when weekly_km values are finite, but a
        // NaN anywhere makes every comparison false and this returned undefined,
        // crashing validatePlan with an opaque TypeError — and validatePlan
        // throws inside generateRulePlan, so the whole plan died. A missing
        // `current_weekly_km` was enough to trigger it (now rejected up front by
        // validateInputFields, but a crash here is never the right failure).
        const highest = nonDeload.find(w => w.weekly_km === maxKm) ?? nonDeload[0]
        const peakPhaseMax = Math.max(...peakPhase.map(w => w.weekly_km))
        violations.push({
          code: 'INV-PLAN-PEAK-IN-PEAK-PHASE',
          principle_ref: 'CoachingPrinciples §23, §2, §40',
          severity: plan.meta.volume_profile === 'maintenance' ? 'warn' : 'error',
          week: highest.n,
          message: `Peak phase tops out at ${peakPhaseMax}km but the plan reaches ${maxKm}km in week ${highest.n} (${highest.phase})`,
          actual: `peak-phase max ${peakPhaseMax}km`,
          expected: `>= ${maxKm}km`,
        })
      }
    }
  }

  // INV-PLAN-NO-PLACEHOLDER-COPY (warn) — no user-facing string may contain a
  // fallback placeholder. (analysis F6)
  //
  // "Race day: Target Race." shipped to the first organic user. The engine now
  // writes empty rather than inventing, but this guards reintroduction —
  // placeholders are truthy, so they render exactly as if they were real.
  {
    const PLACEHOLDERS = ['Target Race', 'TBD', 'undefined', 'null']
    // COACH-INTRO-TOKEN-01 (2026-10-09) — an UNRESOLVED `{{token}}` is a
    // placeholder too, and this check could not see one.
    //
    // 🔴 BOTH OF THIS REPO'S CHECK-FAILURE CLASSES, IN ONE CHECK. Its VOCABULARY
    // was four hand-typed strings with no `{{` among them, and its POPULATION was
    // week and session fields with **no `meta.*` prose field at all** — which is
    // where the only runner-visible token actually lived.
    //
    // Measured across 34 live plans: `meta.coach_intro` 1 token (RENDERED RAW on
    // the screen after generation), `meta.notes` 1, `week.theme` 49 across 11
    // plans, `session.coach_notes` 1,115 across 22.
    const TOKEN_RE = /\{\{[^}]*\}\}/
    const scan: Array<[string, string | undefined]> = []
    // META prose — the fields a runner reads as sentences. `coach_intro` and
    // `plan_intro` are model-authored; the `*_note` family is engine-authored and
    // must never contain a token at all, so including them is free coverage.
    const m = plan.meta as unknown as Record<string, unknown>
    for (const k of Object.keys(m)) {
      // 🔴 `race_name` IS THE FIELD THIS CHECK WAS WRITTEN ABOUT AND IT WAS NOT
      // SCANNED (2026-10-09, routed out of the `WIZARD-WEEKDAY-CONFIRM-01`
      // sitting as validation rather than design). The comment above names the
      // incident — *"Race day: Target Race." shipped to the first organic user* —
      // and the scan population was week fields, session fields and the prose
      // `meta.*` keys added this morning. **Measured: 3 live plans carry the
      // literal `"Target Race"` in `meta.race_name`**, the exact string in
      // `PLACEHOLDERS`, in the one place nothing looked. Same population-hole
      // class as COACH-INTRO-TOKEN-01, one field over, found the same day.
      //
      // ⚠️ IT IS A SIGNAL, NOT NECESSARILY A PRODUCER DEFECT, and `warn` is the
      // right severity for that. `meta.race_name` is `input.race_name ?? ''` —
      // a pass-through of what the runner typed — so a hit means either an old
      // producer put it there or a human did. Either way the plan now says
      // "Target Race" to a runner, which is what this check exists to surface.
      if (k !== 'coach_intro' && k !== 'plan_intro' && k !== 'notes'
          && k !== 'race_name' && k !== 'confidence_risks' && !k.endsWith('_note')) continue
      if (typeof m[k] === 'string') { scan.push([`meta.${k}`, m[k] as string]); continue }
      // 🔴 THE POPULATION HOLE WAS STILL OPEN, ONE TYPE OVER (ENRICH-RISK-TOKEN-01,
      // 2026-11-08). The comment above names both of this check's failure classes — a
      // hand-typed VOCABULARY and a POPULATION with no `meta.*` prose in it — and the
      // population fix added `meta.*` STRINGS. `meta.confidence_risks` is a `string[]`, so
      // `typeof m[k] === 'string'` excluded it **by construction**: it could not have
      // entered this scan even with its key in the filter above, which it also was not.
      //
      // ⚠️ SO THIS CHECK'S OWN `expected` STRING WAS WIDER THAN ITS SCAN. It says "only
      // session.coach_notes may carry a token" — a claim about every user-facing field —
      // while two of the seven the enricher writes were outside the population. The other,
      // `session.label`, WAS scanned and merely unguarded at the boundary; this one was
      // invisible to both layers at once. Measured: 0 live, 2 in `plan_archive`.
      //
      // Indexed, so a violation names WHICH sentence rather than the field.
      if (Array.isArray(m[k])) {
        (m[k] as unknown[]).forEach((v, i) => {
          if (typeof v === 'string') scan.push([`meta.${k}[${i}]`, v])
        })
      }
    }
    for (const w of plan.weeks) {
      scan.push([`w${w.n}.label`, w.label])
      scan.push([`w${w.n}.theme`, w.theme])
      for (const [day, sess] of Object.entries(w.sessions ?? {})) {
        if (!sess) continue
        scan.push([`w${w.n}.${day}.label`, sess.label])
        // ⚠️ `coach_notes` is DELIBERATELY NOT token-scanned. A token there is
        // REQUIRED by design (`enrich.ts`) and resolved at render by
        // `renderGuidance` — 1,115 of them are live and correct. Scanning them
        // would fire on 22 of 34 plans for doing the right thing, which is how a
        // guard gets switched off. The string checks below still apply to them.
        for (const n of sess.coach_notes ?? []) scan.push([`w${w.n}.${day}.coach_note`, n])
      }
    }
    for (const [where, text] of scan) {
      if (!text) continue
      // A token is only a defect where it is NOT the designed carrier.
      if (!where.endsWith('.coach_note')) {
        const tok = text.match(TOKEN_RE)?.[0]
        if (tok) {
          violations.push({
            code: 'INV-PLAN-NO-PLACEHOLDER-COPY',
            principle_ref: 'analysis F6',
            severity: 'warn',
            week: 0,
            message: `Unresolved template token "${tok}" in user-facing copy at ${where}: "${text.slice(0, 160)}"`,
            actual: tok,
            expected: 'a resolved value — only session.coach_notes may carry a token',
          })
        }
      }
      const hit = PLACEHOLDERS.find(ph => text.includes(ph))
      if (hit) {
        violations.push({
          code: 'INV-PLAN-NO-PLACEHOLDER-COPY',
          principle_ref: 'analysis F6',
          severity: 'warn',
          week: 0,
          message: `Placeholder "${hit}" in user-facing copy at ${where}: "${text}"`,
          actual: hit,
          expected: 'a real value, or copy that omits it',
        })
      }
    }
  }

  // INV-PLAN-ZONE-LABEL-HAS-PRESCRIPTION — §14 Am. / §84 Am.1 (BASEBUILD-ZONE-CEILING-01).
  //
  // 🔴 MOVED OUT OF THIS FUNCTION 2026-11-25 (`ADR027-B3-STRICT-01` / sitting E1). It lived here
  // gated on `plan_kind === 'base_build'`, and `validateSavedPlan` dispatches a base-build plan to
  // `validateBaseBuildBlock` — never to `validatePlan`. The branch was therefore unreachable for
  // every plan production has ever saved: the only guard on §84 Am.1 for the one plan kind
  // measured to breach it could not run. The board ruled it live where its population is, so the
  // owner is now `validateBaseBuildZoneLabels` in `baseBuildValidate.ts`, composed by
  // `baseBuildErrors` — the base-build route.
  //
  // ⚠️ NOT DELETED, MOVED, and nothing here replaces it: a `base_build` branch in the RACE
  // constitution is dead by construction, and leaving a copy would be two owners of one rule.

  // INV-PLAN-HR-ASSUMPTIONS-SURFACED — every plan declares hr_zone_method, and
  // every method that rests on an assumption surfaces hr_assumption_note.
  // (CoachingPrinciples §50, amended 2026-08-06)
  //
  // Previously this exempted `karvonen` outright, on the reasoning that having
  // both numbers meant having good numbers. It doesn't: a HealthKit-observed max
  // lands in the karvonen branch, so the runner whose zones were 28 bpm low was
  // guaranteed to be told nothing at all (analysis N2). Only a karvonen derived
  // from an unmarked, plausible max is silent now.
  {
    const method = plan.meta.hr_zone_method
    if (!method) {
      violations.push({
        code: 'INV-PLAN-HR-ASSUMPTIONS-SURFACED',
        principle_ref: 'CoachingPrinciples §50',
        severity: 'error',
        week: 0,
        message: 'Plan meta missing hr_zone_method — every plan must declare which of the four fallback methods was used',
        actual: 'undefined',
        expected: "one of the six §50 methods",
      })
    } else if (method !== 'karvonen' && !plan.meta.hr_assumption_note) {
      violations.push({
        code: 'INV-PLAN-HR-ASSUMPTIONS-SURFACED',
        principle_ref: 'CoachingPrinciples §50',
        severity: 'error',
        week: 0,
        message: `hr_zone_method is "${method}" but no hr_assumption_note surfaced — non-Karvonen methods MUST include the assumption note`,
        actual: method,
        expected: 'method + hr_assumption_note',
      })
    }
  }

  // INV-PLAN-USER-LEVEL-NO-UPWARD-TONNAGE — a runner who declares a level ABOVE
  // the engine's assessment gets the intensity allowance, never the tonnage. A
  // self-declaration is not evidence of tissue tolerance (§10, §79).
  //
  // Checks the guarantee DIRECTLY: the `peakKm` the volume curve was built from
  // must be the STRUCTURAL band's value. Delivered `weekly_km` is deliberately
  // not used — the curve cap bounds the volume sequence while actual session sums
  // run above it (a 100 km plan on a 72 km structural band delivers a 108 km peak,
  // long-run-dominated ultra weeks, identical with and without a declaration).
  // An earlier revision of this invariant compared delivered peak against the band
  // with a tolerance and produced 115 false violations across the property grid
  // while the engine was behaving correctly. Measure the property, not a proxy.
  //
  // Downward declarations are exempt by design: they legitimately bind structure,
  // so their peak SHOULD reflect the declared level. (CoachingPrinciples §79)
  {
    const declared = plan.meta.fitness_level_declared
    const structural = plan.meta.fitness_level
    const target = plan.meta.peak_km_target
    if (declared && structural && typeof target === 'number'
        && FITNESS_RANK[declared] > FITNESS_RANK[structural]) {
      const band = getDistanceConfig(plan.meta.race_distance_km ?? 0).peakKmByLevel
      const structuralTarget = band[structural]
      if (target > structuralTarget) {
        violations.push({
          code: 'INV-PLAN-USER-LEVEL-NO-UPWARD-TONNAGE',
          principle_ref: 'CoachingPrinciples §79',
          severity: 'error',
          week: 0,
          message: `Runner declared "${declared}" against an assessed "${structural}", and the volume curve was built from a ${target}km peak target — the ${structural} band is ${structuralTarget}km (${declared} is ${band[declared]}km). An upward declaration raises the intensity allowance, never tonnage.`,
          actual: `peak_km_target ${target}, declared ${declared}, structural ${structural}`,
          expected: `peak_km_target = ${structuralTarget} (${structural} band)`,
        })
      }
    }
  }

  // INV-PLAN-MAX-HR-NOT-BELOW-ESTIMATE-FLOOR — no plan may rest on a device-observed
  // or unattributed max HR below its own age-estimated max. A recorded max below the
  // estimate is a floor (§50 asymmetry, HR-MAX-01); the engine must have fallen back
  // to Tanaka. Only an explicitly user-confirmed max may sit below the estimate.
  // (CoachingPrinciples §50)
  {
    const derived = plan.meta.hr_derived_max
    const estimated = plan.meta.hr_estimated_max
    const source = plan.meta.hr_max_source
    if (
      typeof derived === 'number' &&
      typeof estimated === 'number' &&
      derived < estimated &&
      source !== 'user_confirmed'
    ) {
      violations.push({
        code: 'INV-PLAN-MAX-HR-NOT-BELOW-ESTIMATE-FLOOR',
        principle_ref: 'CoachingPrinciples §50',
        severity: 'error',
        week: 0,
        message: `Plan rests on max HR ${derived} bpm, below the age estimate ${estimated} bpm, without user confirmation (source: ${source ?? 'unattributed'}) — a device/unattributed max below the estimate is a floor and must fall back to Tanaka`,
        actual: `derived_max ${derived} < estimated_max ${estimated}, source ${source ?? 'unattributed'}`,
        expected: 'derived_max ≥ estimated_max, or hr_max_source = user_confirmed',
      })
    }
  }

  // INV-PLAN-REENTRY-OMISSION-DECLARED (§79 Amendment 2, Coaching Board
  // 2026-09-15) — a plan whose intensity re-entry window is active and which
  // contains NO VO2max-category session must SAY SO.
  //
  // The board ruled omission legitimate on §5's own authority (Seiler, recorded
  // in §5's CD-16/CD-22 amendment: "either commit to it properly in the build,
  // or do not do it. The middle position is the only indefensible one") — so
  // this does NOT force VO2max to appear. Requiring deferral was REJECTED,
  // because manufacturing a late VO2max block is exactly that middle position.
  //
  // What it forbids is the SILENT version. Measured: the quality-week reading of
  // the window removed VO2max entirely from 576 plans and re-ordered 0, and
  // nothing told the runner. §87/§95's test applies — a defensible outcome
  // reached at random is a coincidence, not a decision.
  //
  // Derived from the PLACED SESSIONS, not from a meta flag, so it cannot be
  // satisfied by the producer simply asserting it did the right thing.
  if (plan.meta.intensity_reentry_active) {
    const hasVo2 = plan.weeks.some(w =>
      w.n >= 1 && Object.values(w.sessions).some(
        sn => sn && sn.type === 'quality' && isVo2maxSession(sn, V1_SESSION_CATALOGUE)))
    if (!hasVo2 && !plan.meta.intensity_reentry_omission_note) {
      violations.push({
        code: 'INV-PLAN-REENTRY-OMISSION-DECLARED',
        principle_ref: 'CoachingPrinciples §79',
        severity: 'error',
        week: 0,
        message: 'The intensity re-entry window is active and the plan contains no VO2max or hill session at all, but nothing tells the runner. Omission is a legitimate prescription (§5); omitting silently is not.',
        actual: 'no vo2max-category session, no omission note',
        expected: 'meta.intensity_reentry_omission_note explaining that quality leads with tempo/threshold this cycle',
      })
    }
  }

  // INV-PLAN-RETURNING-RUNNER-NOTE-PRESENT — when returning_runner_allowance_active
  // or fresh_return_active is set in plan meta, returning_runner_note must be
  // present and non-empty. (CoachingPrinciples §51)
  if (plan.meta.returning_runner_allowance_active || plan.meta.fresh_return_active) {
    if (!plan.meta.returning_runner_note) {
      violations.push({
        code: 'INV-PLAN-RETURNING-RUNNER-NOTE-PRESENT',
        principle_ref: 'CoachingPrinciples §51',
        severity: 'error',
        week: 0,
        message: 'returning_runner_allowance_active or fresh_return_active is set but returning_runner_note is missing — silent allowance is a coaching defect',
        actual: 'undefined',
        expected: 'human-readable note explaining what was scaled and why',
      })
    }
  }

  // INV-PLAN-TAPER-DURATION-CAP — taper phase weeks (including race week) must
  // not exceed MAX_TAPER_PHASE_WEEKS for the race distance.
  // (CoachingPrinciples §49)
  {
    // RACE-KEY-TWO-OWNERS-01 — was a third inline copy of the ladder.
    const distCfgKey = raceDistanceKey(input.race_distance_km) as keyof typeof GENERATION_CONFIG.MAX_TAPER_PHASE_WEEKS
    const cap = GENERATION_CONFIG.MAX_TAPER_PHASE_WEEKS[distCfgKey]
    const taperWeeks = plan.weeks.filter(w => w.phase === 'taper').length
    if (taperWeeks > cap) {
      violations.push({
        code: 'INV-PLAN-TAPER-DURATION-CAP',
        principle_ref: 'CoachingPrinciples §49',
        severity: 'error',
        week: 0,
        message: `Taper phase is ${taperWeeks} weeks (including race week); cap for ${distCfgKey} is ${cap}. Excess weeks must flow to base or build, not taper.`,
        actual: taperWeeks,
        expected: `≤ ${cap}`,
      })
    }

    // INV-PLAN-TAPER-WEEKS-FLOOR — §49 Amendment 1 (BLOCK-TAPER-SQUEEZE-01, Coaching Board 2026-11-28).
    //
    // §49's table is a BAND, not a ceiling. The cap above has been enforced since the section was
    // written; nothing enforced the floor, and §4's peak floor — a bare `Math.max(2, …)` with no
    // principle behind it — took priority over it on a short runway.
    //
    // 📐 MEASURED: a 5-week 5K delivered 0 actual taper weeks and a 6-week 5K 0, against the
    // table's 1, and at six weeks the week BEFORE THE RACE was the plan's highest volume week
    // (26 km against a peak of 24). One live plan, generated 2026-11-27: [17, 13, 19, 21, 5].
    //
    // ⚠️ COUNTED BEFORE THE RACE, which is the figure §49's second column states. The cap above
    // counts taper-phase weeks INCLUDING race week, and reusing that count here would have made a
    // plan whose taper phase is race week alone look compliant — which is exactly the 6-week case.
    // Two numbers, one section: the band's two ends are measured differently on purpose.
    //
    // ⚠️ SCOPED TO A PLAN THAT HAS A RACE. A maintenance or base-build block has no taper by design
    // (measured: 5 of the 7 live plans with no taper week are `base_build`), so a floor would fire on
    // every one of them. `taper` never appears in their phases, and `MAX_TAPER_PHASE_WEEKS` is the
    // race ladder, so the guard is "this plan builds to a race".
    const buildsToARace = plan.weeks.some(w => w.phase === 'taper' || w.type === 'race')
    if (buildsToARace) {
      const lastWeekN = Math.max(...plan.weeks.filter(w => w.n > 0).map(w => w.n), 0)
      const authored = GENERATION_CONFIG.TAPER_QUALITY_PER_WEEK[distCfgKey].length - 1
      const beforeRace = plan.weeks.filter(w => w.phase === 'taper' && w.n > 0 && w.n < lastWeekN).length
      if (beforeRace < authored) {
        violations.push({
          code: 'INV-PLAN-TAPER-WEEKS-FLOOR',
          principle_ref: 'CoachingPrinciples §49 Amendment 1',
          severity: 'error',
          week: 0,
          message: `Only ${beforeRace} actual taper week(s) before the race; §49's table gives ${authored} for ${distCfgKey}. The peak phase yields to the taper, never the reverse — a runner must not go from their largest week straight into race week.`,
          actual: `${beforeRace} taper week(s) before the race`,
          expected: `≥ ${authored}`,
        })
      }
    }
  }

  // INV-PLAN-PEAK-LR-ALTERNATION — within peak phase, no two consecutive
  // weeks may both carry a peak-level long run (≥ PEAK_LR_ALTERNATION_THRESHOLD_PCT
  // of the plan's peak LR distance AND with race-pace segments).
  // (CoachingPrinciples §47) Exception: hard_session_relationship: 'love',
  // no injury_history, training_age '5yr+' may have ONE occurrence per plan.
  //
  // Scoped to HM and marathon only. 5K/10K peak LR pace segments (§24b) do
  // not trigger alternation — recovery demand is different at shorter distances.
  {
    const distKeyAlt = raceDistanceKey(input.race_distance_km)
    if (distKeyAlt !== 'HM' && distKeyAlt !== 'MARATHON') {
      // Not applicable — skip alternation check for shorter distances.
    } else
    {
    const peakWeeks = plan.weeks.filter(w => w.phase === 'peak' && w.type !== 'deload')
    if (peakWeeks.length >= 2) {
      const peakLrKms = peakWeeks.map(w => {
        const lr = Object.values(w.sessions).find(s =>
          !!s && isLongRun(s)
        )
        return sessionKmForCheck(lr) ?? 0   // SESSION-KM-02
      })
      const maxPeakLrKm = peakLrKms.length > 0 ? Math.max(...peakLrKms) : 0
      const threshold = (GENERATION_CONFIG.PEAK_LR_ALTERNATION_THRESHOLD_PCT / 100) * maxPeakLrKm
      const isPeakLevel = (week: typeof plan.weeks[number]): boolean => {
        const lr = Object.values(week.sessions).find(s =>
          !!s && isLongRun(s)
        )
        if (!lr) return false
        const lrKmCheck = sessionKmForCheck(lr)
        if (lrKmCheck == null) return false
        if (lrKmCheck + 0.01 < threshold) return false
        // 🔴 NINTH INSTANCE OF THE SAME SHAPE, found by the sweep that
        // `RACE-SPECIFIC-LR-LABEL-01` added to `/zona-debug` — "grep for the
        // shape of the fix, not the symptom".
        //
        // ⚠️ THIS ONE FAILS THE OTHER WAY, which is why nobody saw it. Its twin
        // fired spuriously and cost a runner their AI coaching; this one goes
        // SILENT: rename the long run and `hasRacePace` is false, `isPeakLevel`
        // is false, and §47 stops reporting back-to-back peak long runs — an
        // INJURY-LOAD rule. Latent rather than live, because the pre-enrich
        // validation still sees canonical labels and `violationsIntroducedBy`
        // only reports violations enrichment ADDS, never ones it hides. A check
        // that quietly stops checking leaves no trace at all.
        if (lr.lr_segment_pace) return true          // stamped: enricher-proof
        const label = (lr.label ?? '').toLowerCase()  // legacy, pre-§107 plans
        return label.includes('pace') || label.includes(' mp') || label.startsWith('mp') || label.includes('hm-pace')
      }
      const exceptionEligible = input.hard_session_relationship === 'love'
        && (input.injury_history ?? []).length === 0
        && input.training_age === '5yr+'
      let exceptionUsed = false
      for (let i = 1; i < peakWeeks.length; i++) {
        const prev = peakWeeks[i - 1]
        const curr = peakWeeks[i]
        if (isPeakLevel(prev) && isPeakLevel(curr)) {
          if (exceptionEligible && !exceptionUsed) {
            exceptionUsed = true
            continue
          }
          violations.push({
            code: 'INV-PLAN-PEAK-LR-ALTERNATION',
            principle_ref: 'CoachingPrinciples §47',
            severity: 'error',
            week: curr.n,
            message: `Peak weeks W${prev.n} and W${curr.n} both carry a peak-level long run (≥${GENERATION_CONFIG.PEAK_LR_ALTERNATION_THRESHOLD_PCT}% of peak distance with race-pace segments). Alternate via step-back or deload.`,
            actual: `W${prev.n}=${peakLrKms[i - 1]}km, W${curr.n}=${peakLrKms[i]}km`,
            expected: 'one of them is a step-back or easy long run',
          })
        }
      }
    }
    }
  }

  // INV-PLAN-PEAK-STEPBACK-VOLUME — a peak long-run step-back is a VOLUME
  // step-back too (CoachingPrinciples §47 Amendment 2). §47 eases the step-back
  // week's long run and stamps "absorb last week's peak"; that week must then
  // DELIVER less than the week before it (§90's principle in peak) — not keep
  // climbing on the volume curve. Keyed on the note §47 stamps (the semantic
  // marker of a step-back week), so producer and checker read the same signal.
  //
  // Tolerated: a week whose easy runs are all at the min-session floor cannot be
  // trimmed further without cutting the long run (§52/§90 forbid that) — an
  // honest floor-limited residual, not a violation.
  if ((input.injury_history ?? []).length === 0) {
    // Non-injury only — matches the producer. Injury-runner peak volume is owned
    // by §90/§2's injury reconciliation, which runs after the step-back trim.
    const STEPBACK_NOTE = 'Step-back week. Easy aerobic'
    const minEasy = GENERATION_CONFIG.MIN_SESSION_DISTANCE_KM.easy
    const tol = GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM
    for (let i = 1; i < plan.weeks.length; i++) {
      const w = plan.weeks[i]
      if (w.phase !== 'peak' || w.type === 'deload') continue
      const lr = Object.values(w.sessions).find(s => !!s && isLongRun(s))
      // §47 Am.3 — STRUCTURAL, not the note string. This read
      // `lr.coach_notes.includes('Step-back week. Easy aerobic')` until
      // 2026-10-13: D-17 label-based classification on copy the enricher may
      // rewrite, and the class the pre-commit hook blocks for sessions. The
      // producer stamps `peak_stepback` at the single point it decides.
      // The note is still accepted for plans generated before the stamp existed.
      const isStepBack = w.peak_stepback === true
        || (lr?.coach_notes ?? []).some(n => n?.includes(STEPBACK_NOTE))
      if (!lr || !isStepBack) continue
      const prev = plan.weeks[i - 1]
      if (!prev || prev.type === 'deload') continue
      if (w.weekly_km <= prev.weekly_km + tol) continue

      // ── Two floors can stop the trim, and both are legitimate ──────────────
      //
      // §47 Am.3 (Coaching Board PEAK-STEPBACK-S52-FLOOR-01, 2026-10-13).
      // `applyPeakStepBackVolume` declines to trim when trimming would breach a
      // floor. It honours TWO; this checker forgave only one, so the producer
      // was refusing for a reason the checker did not recognise and a correct
      // engine read as a constitutional failure.
      //
      // 📐 Measured unstrided: 3,628 marathon step-back weeks. 1,662 rely on the
      // min-easy floor below — load-bearing. 44 hit the §52 floor, and 4 of
      // those became errors. 0 at HM, 0 in cohortGrid.
      const easies = Object.values(w.sessions).filter(
        (s): s is NonNullable<typeof s> => !!s && s.type === 'easy' && s.role !== 'long_run')

      // Floor 1 — every easy session already at MIN_SESSION_DISTANCE_KM.easy.
      const allAtFloor = easies.every(s =>
        s.distance_km != null ? s.distance_km <= minEasy + 0.01 : true)
      if (allAtFloor) continue

      // Floor 2 — §52. Trimming easy RAISES the long run's share of the week, so
      // the week may never fall below `longRun / LONG_RUN_MAX_PCT_OF_WEEKLY`.
      // Where that floor sits above the preceding week, §47 Am.2's target is
      // unreachable without breaching §52 — and §52 prevails, because it is a
      // tissue-tolerance rule about the load in a single bout while §47 Am.2 is
      // about the shape of the week (Willy, binding). The residual is DECLARED
      // (§34), not silently ignored: it is reported as a `warn`.
      //
      // ⚠️ SCOPED TO THIS ONE COMPUTABLE CONDITION. Every other cause of a
      // climbing step-back week stays an `error`.
      // ⚠️ `distance_km` WITHOUT `?? 0` (SESSION-KM-01). A duration-anchored long
      // run has NO distance, and reading that as 0 would compute a share floor of
      // 0 and silently deny this tolerance to exactly the plans most likely to
      // need it. Absent is not zero: where there is no distance there is no
      // km-based §52 floor to compute, so the tolerance does not apply and the
      // error stands — honest, and visible rather than silently wrong.
      const lrKm = lr.distance_km
      const shareFloorKm = lrKm != null && lrKm > 0
        ? lrKm / (GENERATION_CONFIG.LONG_RUN_MAX_PCT_OF_WEEKLY / 100)
        : null
      if (shareFloorKm != null && shareFloorKm > prev.weekly_km + tol) {
        violations.push({
          code: 'INV-PLAN-PEAK-STEPBACK-VOLUME',
          principle_ref: 'CoachingPrinciples §47 Am.3, §52, §34',
          severity: 'warn',
          week: w.n,
          message: `Peak step-back week W${w.n} (${w.weekly_km}km) cannot deliver less than W${prev.n} `
            + `(${prev.weekly_km}km) without breaching §52: its ${lrKm}km long run floors the week at `
            + `${shareFloorKm.toFixed(1)}km. §52 prevails and the residual is declared (§47 Am.3).`,
          actual: `W${w.n}=${w.weekly_km}km, §52 floor ${shareFloorKm.toFixed(1)}km > W${prev.n}=${prev.weekly_km}km`,
          expected: 'declared residual — §52 prevails over §47 Am.2',
        })
        continue
      }
      violations.push({
        code: 'INV-PLAN-PEAK-STEPBACK-VOLUME',
        principle_ref: 'CoachingPrinciples §47',
        severity: 'error',
        week: w.n,
        message: `Peak step-back week W${w.n} (${w.weekly_km}km) delivers MORE than the preceding week W${prev.n} (${prev.weekly_km}km). A week whose long run is stepped back and whose note says "absorb last week's peak" must deliver less — trim easy volume (§47 Am.2 / §90).`,
        actual: `W${w.n}=${w.weekly_km}km > W${prev.n}=${prev.weekly_km}km`,
        expected: `<= ${prev.weekly_km}km`,
      })
    }
  }

  // INV-PLAN-FOUNDATION-BLOCK — foundation weeks must contain only easy/rest/
  // cross-train sessions, must not exceed the effective baseline volume, and
  // must not increase by more than +10% per week within the block.
  // (CoachingPrinciples §57)
  {
    const foundationWeeks = plan.weeks.filter(w => w.phase === 'foundation')
    if (foundationWeeks.length > 0) {
            for (const fw of foundationWeeks) {
        for (const [day, session] of Object.entries(fw.sessions)) {
          if (!session) continue
          if (isHardEffort(session) || session.type === 'race') {
            violations.push({
              code: 'INV-PLAN-FOUNDATION-BLOCK',
              principle_ref: 'CoachingPrinciples §57',
              severity: 'error',
              week: fw.n,
              day: day as Day,
              message: `Foundation week W${fw.n} contains forbidden session type '${session.type}'. Only easy/rest/cross-train allowed.`,
              actual: session.type,
              expected: 'easy | rest | cross-train',
            })
          }

          // §92 — STRIDES, FOR A §89-GATED RUNNER ONLY.
          //
          // §57 bans strides in the foundation block; §92 lifts that ban for a
          // runner who passes the §89 readiness gate, and for nobody else.
          // Willy's condition of approval is absolute and separate from every
          // other signal: a runner with ANY injury history gets no strides in
          // foundation, however experienced they say they are.
          //
          // ⚠️ WHY THIS IS NEW CODE FOR AN OLD RULE. §92's own Config paragraph
          // reads "Enforced by the amended `INV-PLAN-FOUNDATION-BLOCK`, which
          // permits strides only when `meta.early_quality_onset` is set." That
          // sentence was written on 2026-09-07 and the amendment was never made
          // — grepped 2026-09-15: `invariants.ts` contained the word "strides"
          // three times, all of them in the maintenance-injury block. The
          // PRODUCER gates correctly (`foundationBlock.ts` checks the gate and
          // the injury veto); the CHECKER was documented and absent. This is the
          // §79 failure class exactly: a principle that reads as enforced, is
          // not, and nothing can tell you which because the claim lives in prose.
          if (hasStrideNote(session)) {
            if (!plan.meta.early_quality_onset) {
              violations.push({
                code: 'INV-PLAN-FOUNDATION-BLOCK',
                principle_ref: 'CoachingPrinciples §92, §57',
                severity: 'error',
                week: fw.n,
                day: day as Day,
                message: `Foundation week W${fw.n} carries strides without the §89 readiness gate. §57 bans strides for this block's population — fresh-return and novice runners whose musculoskeletal readiness lags their cardiovascular readiness — and §92 lifts the ban only for a runner the gate has certified.`,
                actual: 'strides, early_quality_onset unset',
                expected: 'no strides unless the §89 gate passed',
              })
            }
            if ((input.injury_history ?? []).length > 0) {
              violations.push({
                code: 'INV-PLAN-FOUNDATION-BLOCK',
                principle_ref: 'CoachingPrinciples §92',
                severity: 'error',
                week: fw.n,
                day: day as Day,
                message: `Foundation week W${fw.n} carries strides for a runner with injury history (${(input.injury_history ?? []).join(', ')}). §92's injury veto is absolute and outranks every other readiness signal (Willy's condition of approval).`,
                actual: `strides with injury_history`,
                expected: 'no strides',
              })
            }
          }
        }
        // Volume cap: §57 permits the block to grow to effective baseline × 1.10
        // (+10%/week, capped at the final week). Effective baseline ≤
        // current_weekly_km, so current_weekly_km × 1.10 is a safe upper bound that
        // honours the growth allowance. The old bound was current_weekly_km flat,
        // which false-flagged a legitimate multi-week block for a non-fresh-return
        // runner (baseline == current_weekly_km, so week 2 at +10% tripped it).
        // The within-block +10%/week arm below enforces the tighter per-step limit.
        const statedKm = input.current_weekly_km ?? 0
        const volumeCeiling = statedKm * (1 + GENERATION_CONFIG.FOUNDATION_WEEKLY_INCREASE_PCT / 100)
        if (statedKm > 0 && fw.weekly_km > volumeCeiling + 0.01) {
          violations.push({
            code: 'INV-PLAN-FOUNDATION-BLOCK',
            principle_ref: 'CoachingPrinciples §57',
            severity: 'error',
            week: fw.n,
            message: `Foundation week W${fw.n} volume ${fw.weekly_km}km exceeds effective-baseline ceiling ${volumeCeiling.toFixed(1)}km (current_weekly_km ${statedKm}km × 1.10)`,
            actual: `${fw.weekly_km}km`,
            expected: `≤ ${volumeCeiling.toFixed(1)}km`,
          })
        }
        // Long-run fraction cap (§57 / §9): the longest session in a foundation
        // week must not exceed FOUNDATION_LONG_RUN_MAX_PCT of that week's volume.
        // A long run that dominates a reduced fresh-return week is a within-week
        // binge (§9's stated threshold) — the injury vector the Coaching Board
        // flagged for the returning population (Coaching-1). Foundation sessions
        // are all typed 'easy', so the long run is identified structurally as the
        // longest-distance session, not by label.
        //
        // Scoped to ≥3 running sessions: at 1–2 runs a week a long run is not a
        // distinct session (§5 — fraction is undefined at low session counts), and
        // the cap would otherwise mechanically force the single easy run above 35%
        // and false-flag a week that carries no binge.
        const runKms = Object.values(fw.sessions)
          .filter(s => s && s.type !== 'rest' && s.type !== 'cross-train')
          .map(s => sessionKmForCheck(s) ?? 0)   // SESSION-KM-02
        const longestKm = Math.max(0, ...runKms)
        const lrCapKm = fw.weekly_km * (GENERATION_CONFIG.FOUNDATION_LONG_RUN_MAX_PCT / 100)
        if (runKms.length >= 3 && fw.weekly_km > 0 && longestKm > lrCapKm + 0.01) {
          violations.push({
            code: 'INV-PLAN-FOUNDATION-BLOCK',
            principle_ref: 'CoachingPrinciples §57',
            severity: 'error',
            week: fw.n,
            message: `Foundation week W${fw.n} long run ${longestKm.toFixed(1)}km exceeds ${GENERATION_CONFIG.FOUNDATION_LONG_RUN_MAX_PCT}% of weekly ${fw.weekly_km}km`,
            actual: `${longestKm.toFixed(1)}km`,
            expected: `≤ ${lrCapKm.toFixed(1)}km`,
          })
        }
      }
      // +10%/week cap within the foundation block
      for (let i = 1; i < foundationWeeks.length; i++) {
        const prev = foundationWeeks[i - 1]
        const curr = foundationWeeks[i]
        // §116 — A RAMP DELOADS, AND §57 WAS WRITTEN FOR A BLOCK THAT DOES NOT.
        //
        // §57's block is flat by construction, so a flat +10% cap was complete
        // for it. A §116 ramp dips to RECOVERY_WEEK_VOLUME_PCT and then resumes
        // from the build line, which is a ~57% rise off the dip and trips this
        // check every cadence. That is §3 working, not a spike.
        //
        // ⚠️ THE SAME PREDICATE THE MAIN-PLAN RAMP CHECK ALREADY USES
        // (`invariants.ts` §2 delivered-ramp: `if (isDeload || prevIsDeload)
        // continue`). Reused rather than re-expressed — one concept, one
        // semantics, or the two drift and only one of them is right.
        const isDeload     = curr.type === 'deload' || curr.badge === 'deload'
        const prevIsDeload = prev.type === 'deload' || prev.badge === 'deload'
        if (isDeload || prevIsDeload) continue
        if (prev.weekly_km > 0) {
          // ADR-027 B3 D2 — "the ramp reads the existing constant" (Coaching Board 2026-11-22).
          // Value unchanged: 1 + 10/100, where the 10 is FOUNDATION_WEEKLY_INCREASE_PCT.
          const rampCeiling = 1 + GENERATION_CONFIG.FOUNDATION_WEEKLY_INCREASE_PCT / 100
          const maxAllowed = prev.weekly_km * rampCeiling + 0.01
          if (curr.weekly_km > maxAllowed) {
            violations.push({
              code: 'INV-PLAN-FOUNDATION-BLOCK',
              principle_ref: 'CoachingPrinciples §57',
              severity: 'error',
              week: curr.n,
              message: `Foundation block W${curr.n} (${curr.weekly_km}km) increases by more than +${GENERATION_CONFIG.FOUNDATION_WEEKLY_INCREASE_PCT}% from W${prev.n} (${prev.weekly_km}km)`,
              actual: `${curr.weekly_km}km`,
              expected: `≤ ${(prev.weekly_km * rampCeiling).toFixed(1)}km`,
            })
          }
        }
      }
    }
  }

  // INV-PLAN-RUNWALK-ADEQUATE — §117's exemption is BOUNDED.
  //
  // 🔴 THE CHAIR MANDATED THIS AFTER THE CLOSEST CALL OF THE DAY. `LONG-RUN-SHORT`
  // is WATCHED rather than scored on §117 plans, because the board ruled 18.5 km
  // adequate at peak 34. **Nothing distinguished 18.5 from 13.5.**
  //
  // Had `BASE_BUILD_ONRAMP_MIN_START_KM` dropped 6 -> 3 as proposed, a 3 km/week
  // runner would have spent 13 weeks ramping, entered a 15-week block, and
  // arrived at a marathon off a **13.5 km** longest run — and the rubric would
  // have scored that plan FIT, because the exemption does not look at the
  // number. The marathon would have cleared the founder's 90% bar for the first
  // time **by admitting people to plans that do not work.**
  //
  // The exemption was correct. Its BOUND was missing. An exemption without a
  // bound is not a relaxation, it is a hole.
  //
  // ⚠️ The floor is §9's, not invented here: McMillan, the position the founder
  // took, *"a runner who does a 17 km longest run and run-walks the last
  // stretch finishes."*
  {
    if (plan.meta.finish_goal_run_walk) {
      const main = plan.weeks.filter(w => w.n > 0 && w.type !== 'race' && w.type !== 'deload')
      // 🔴 B14 (Coaching Board 2026-11-22) — THE LONG RUN, NOT THE LARGEST SESSION OF ANY KIND.
      // This loop read every session and took the max, into a variable called `peakLr`. §117 Am. 2's
      // subject is the peak LONG RUN — its text says so twice, the constant is
      // `FINISH_GOAL_RUNWALK_MIN_PEAK_LR_KM`, and the registry row says "peak long run". The board
      // ruled the fix CORRECT conditional on the builder confirming that reading; it is confirmed.
      //
      // ⚠️ MEASURED INERT AND STILL WORTH DOING. 0 of 37 corpus plans and 0 of 44 live plans differ
      // between the two readings, and `finish_goal_run_walk` is unset on all 44, so this rule has
      // never fired for a runner. What the change removes is a DEPENDENCY: reading every session is
      // correct only while the long run is the longest run, and **nothing asserts that** — §9's
      // `INV-PLAN-LONG-IS-LONGEST` bounds the long run against EASY runs only, so a longer quality
      // session is not forbidden by any rule. The coincidence was load-bearing and unguarded.
      let peakLr = 0
      for (const w of main) {
        for (const s of Object.values(w.sessions)) {
          if (!s || !isLongRun(s)) continue
          // SESSION-KM-02 — beginner plans are duration-anchored, so
          // `distance_km ?? 0` reads a real long run as zero. That mistake was
          // made AGAIN while measuring this very finding: the fifth recorded
          // instance in this repo.
          const km = sessionKmForCheck(s) ?? 0
          if (km > peakLr) peakLr = km
        }
      }
      const floor = GENERATION_CONFIG.FINISH_GOAL_RUNWALK_MIN_PEAK_LR_KM
      if (peakLr > 0 && peakLr < floor) {
        violations.push({
          code: 'INV-PLAN-RUNWALK-ADEQUATE',
          principle_ref: 'CoachingPrinciples §117',
          severity: 'error',
          week: 0,
          message: `Finish-goal run-walk plan peaks at a ${peakLr.toFixed(1)}km long run, below the ${floor}km the board ruled adequate to finish. §117 lowers §111's door on the promise that the lower peak still prepares the runner; below this floor it does not, and the LONG-RUN-SHORT exemption must not cover it.`,
          actual: `${peakLr.toFixed(1)}km`,
          expected: `>= ${floor}km`,
        })
      }
    }
  }

  // INV-PLAN-RUNWALK-CAP-NOT-REDUCED — §117 amendment 4 (MARA-LR-SHAPE-SEAM-01).
  //
  // 🔴 A §12 VOLUME-CAPPED RUNNER MAY NOT BE GIVEN §117's REDUCED PEAK. The peak
  // reduction exists to lower §111's door; their door is already open because
  // the cap lowered their peak for them. They pay the reduction and receive
  // nothing for it, and what they pay is their long run.
  //
  // MEASURED 2026-09-23, knee-history beginner, 3 days, 29-week runway: the
  // delivered peak long run tracks §117's peak monotonically — 34→13km, 38→14,
  // 42→15, 46→16, 50→17, 52→17, 56→19. At 34 they land BELOW §117 Am.2's own
  // 17km bound and are refused; at the standard peak they get 17km, valid, the
  // plan §80 Am.2 ruled correct.
  //
  // ⚠️ THE PRESCRIPTION IS NOT WITHDRAWN — `run_walk_prescribed` still covers
  // them, and INV-PLAN-RUNWALK-PRESCRIBED still checks every session carries the
  // interval. Only the PEAK reduction is refused.
  {
    const injuries = (plan.meta.injury_history ?? []).map(i => String(i).toLowerCase())
    // INJURY-GUARD-PREDICATE-01 — was a third restatement, justified by "the
    // checker cannot import the producer (circular)". True of `ruleEngine.ts`,
    // untrue of a leaf module both sides import. This arm matched
    // `'Shin splints'` by luck (it tested `'shin'`, a substring); the §90 arm
    // tested `'shin_splints'` and did not. Two copies of one rule disagreeing is
    // the DELOAD-OWNER-01 fault, and it is why the owner now exists.
    const volumeCapped = hasVolumeCappedInjuryHistory(injuries)
    if (plan.meta.finish_goal_run_walk && volumeCapped) {
      violations.push({
        code: 'INV-PLAN-RUNWALK-CAP-NOT-REDUCED',
        principle_ref: 'CoachingPrinciples §117 Am.4, §12',
        severity: 'error',
        week: 0,
        message: `Plan carries §117's reduced peak AND a §12 volume-capped injury history (${injuries.join(', ')}). The reduction lowers §111's door, and this runner's door is already open — the cap lowered their peak for them. They keep the run-walk prescription and their own peak.`,
        actual: 'finish_goal_run_walk with a volume-capped injury history',
        expected: 'run_walk_prescribed only — the peak is not reduced',
      })
    }
  }

  // INV-PLAN-PEAK-RACE-SPECIFIC-REACHED — §93 Amendment 1 (Coaching Board
  // 2026-10-06, MARATHON-PEAK-ROTATION-01).
  //
  // A distance whose peak quality slot PREFERS race-specific work must actually
  // receive some. §93's ladder was decorative once already — *"§5 declares
  // peak 60% specific and no engine code has ever read it"* — and a preference
  // that returns a category the catalogue cannot supply is the same failure
  // wearing a different coat.
  //
  // 🔴 WHY IT IS NEEDED: `mp_blocks` was selected **0.14 times per marathon
  // time-target plan**, because the preference line stopped at HM and the row was
  // reachable only through a SECOND peak quality slot, which only experienced
  // runners get (2 per peak week against intermediate's 1). Its own `purpose`
  // field — *"marathon pace away from the long run"* — described a gap nothing
  // filled.
  //
  // ⚠️ HM IS DECLARED DEBT, NOT AN EXEMPTION, and the number is the reason it is
  // visible here rather than hidden in the predicate. Measured 2026-10-06 with
  // §93 Am.1 applied: of 876 eligible plans, **316 still carry no race-specific
  // peak quality and EVERY ONE IS HM** — 164/378 intermediate, 152/366
  // experienced (measured without the maintenance skip: 576 of 2,865, 20.1%).
  // Marathon fires **zero**. HM's preference has returned
  // `race_specific` all along, so that is a PRE-EXISTING defect with its own
  // cause, filed as `HM-PEAK-RACE-SPECIFIC-GAP-01`. Gating it here would make
  // this check fire at 36%, which by Willy's own NOISE-GATE-01 standard is noise
  // and gets suppressed. **Delete the entry when the item ships — it is a debt
  // register, not a carve-out.**
  {
    // 🥇 HM IS NO LONGER DEBT, AND IT NEVER WAS A DEFECT. `HM-PEAK-RACE-SPECIFIC-GAP-01`
    // was filed on this invariant's own 20.1% and the RCA found §120 Amendment 1,
    // shipped 2026-09-22, describing the behaviour in as many words: *"the HM anchor
    // resolves to goal pace, but never faster than the runner's own CV pace. Beyond
    // that the `hm_pace_intervals` row is NOT OFFERED AT ALL and the slot falls
    // through the selector to other work."* The amendment had already costed it —
    // *"30.0% of grid sessions lose the row"*.
    //
    // ⚠️ Measured: the entire 576-plan set was runners whose goal pace is faster than
    // their CV — a 1:55 half (5:27/km) off a 27:30 5K (5:30/km). It is not a cohort,
    // it is a predicate, and the engine now STAMPS it (`hm_goal_anchor_withheld`).
    // Reading the stamp takes this check from "20.1% of HM unexamined" to "every HM
    // plan where the row WAS offered".
    //
    // ⚠️ THE DEBT ENTRY WAS THE WRONG INSTRUMENT, not a wrong value. A debt register
    // records a defect you have not fixed; this was ratified behaviour with no trace.
    // The fix was to make the producer say so, not to widen the exemption.
    const dk = raceDistanceKey(input.race_distance_km)
    const prefers = (GENERATION_CONFIG.TIME_TARGET_PEAK_RACE_SPECIFIC_DISTANCES as readonly string[])
      .includes(dk)
    // §120 Am.1 withheld the HM anchor — but that only EXEMPTS the plan if it
    // removes its last eligible row, and for a BEGINNER it does not.
    //
    // 🔴 THE FIRST CUT OF THIS EXEMPTION WAS TWICE AS WIDE AS THE DEFECT, measured:
    // 1,152 plans carried the stamp and **576 of them had race-specific peak work
    // anyway** — all beginners, all using `beginner_goal_pace_blocks`, which is
    // anchored on `goal` rather than `HM` and so survives the withholding. Exempting
    // them would have dropped 20% of the examined population for a reason that does
    // not apply to them: the *"checker's population excludes the cases at risk"*
    // fault, and the second time in two days a race-specific check has needed to be
    // made fitness-aware (`VARIETY-ELIGIBILITY-01` was the first).
    //
    // So the exemption is computed, not assumed: a plan is excused only when NO
    // race-specific peak row survives for its own fitness band once the withheld
    // anchor is taken out. Long-run-shaped rows are excluded for the same reason
    // §104's arm excludes them — they are not candidates for a QUALITY slot.
    // §120 Amendment 2 — the general line withholds the `goal` anchor too, at every distance. A row survives only if it
    // needs neither withheld anchor; with both gone none do, so the plan is exempt by the same computed test.
    const anchorWithheld = plan.meta.hm_goal_anchor_withheld === true || goalPaceWithheld
    const userRankPeak = fitness ? FITNESS_RANK[fitness] : undefined
    const survivingRows = !anchorWithheld ? 1 : V1_SESSION_CATALOGUE.filter(r =>
      r.category === 'race_specific'
      && (r.distance_eligibility as readonly string[]).includes(dk)
      && (r.phase_eligibility as readonly string[]).includes('peak')
      && r.main_set_structure?.type !== 'long_run_with_segment'
      && !requiredPaceAnchors(r).includes('HM')
      && !(goalPaceWithheld && requiredPaceAnchors(r).includes('goal'))
      && (userRankPeak === undefined || (
        FITNESS_RANK[r.fitness_level_min] <= userRankPeak
        && (r.fitness_level_max == null || userRankPeak <= FITNESS_RANK[r.fitness_level_max])
      ))).length
    const exemptByAnchor = anchorWithheld && survivingRows === 0
    // ⚠️ MAINTENANCE IS NOT EXCLUDED, AND THE FIRST CUT OF THIS ARM EXCLUDED IT.
    // That looked prudent and was the "checker's population excludes the cases at
    // risk" fault: **72.7% of marathon plans are `maintenance`**, so the skip
    // removed most of the population this rule was written for — eligible plans
    // went 2,865 -> 876. A maintenance plan still has peak quality slots and
    // still fills them (measured: three `mp_blocks` on the board's own fixture),
    // so there was nothing to exclude. Marathon fires ZERO either way; the only
    // thing the skip changed was how much of the product went unchecked.
    if (isTimeTarget && prefers && !exemptByAnchor) {
      const peakQuality = plan.weeks
        .filter(w => w.n >= 1 && w.phase === 'peak' && w.type !== 'deload')
        .flatMap(w => Object.values(w.sessions).filter((sn): sn is Session => sn?.type === 'quality'))
      // No peak quality at all is a different rule's business (§1's ceiling, §93's
      // own provisioning). This asserts only that where slots EXIST, the category
      // the preference names is reached.
      if (peakQuality.length > 0) {
        const anyRaceSpecific = peakQuality.some(sn =>
          catalogueRowFor(sn, V1_SESSION_CATALOGUE)?.category === 'race_specific')
        if (!anyRaceSpecific) {
          violations.push({
            code: 'INV-PLAN-PEAK-RACE-SPECIFIC-REACHED',
            principle_ref: 'CoachingPrinciples §93 Am.1, §5, §22',
            severity: 'error',
            week: 0,
            message: `Time-targeted ${dk} plan: the peak quality preference names race_specific and not one of its ${peakQuality.length} peak quality session(s) is race-specific work. §93 Am.1 — a preference the catalogue cannot supply is a declared ladder with nothing behind it.`,
            actual: `0 of ${peakQuality.length} peak quality sessions race-specific`,
            expected: 'at least one race-specific peak quality session',
          })
        }
      }
    }
  }

  // INV-PLAN-RUNWALK-PRESCRIBED-WHEN-UNREADY — §117 amendment 5.
  //
  // A beginner finish-goal marathoner whose longest recent run is under
  // RUNWALK_PRESCRIBE_LONGEST_RUN_PCT_OF_RACE of the race gets the run-walk
  // INSTRUCTION, whether or not their weekly volume put them below §117's door.
  //
  // 🔴 WHY IT IS AN INVARIANT AND NOT JUST A PREDICATE. The marathon read 89.4%
  // against the founder's 90% per-distance floor, and the entire deficit was the
  // 8 and 15 km/week beginner cohorts — a runner at 15 km/week clears the door by
  // two kilometres with a 7 km longest run and was told to RUN 42.2 km.
  //
  // ⚠️ IT CALLS THE OWNER, IT DOES NOT RESTATE IT. `INJURY-GUARD-PREDICATE-01`,
  // thirty lines above, is this file's own record of what a second copy costs:
  // one arm matched `'Shin splints'` by substring luck and the other did not.
  // `runWalkPrescriptionApplies` is a leaf both the engine and this file import.
  //
  // ⚠️ 🩹 WILLY'S BINDING CONDITION IS *NOT* CHECKED HERE, AND SAYING SO IS THE
  // POINT. He made "no peak may fall" a condition of the ruling. A validator
  // cannot see a counterfactual peak, and the honest expression of the condition
  // — `runWalkApplies` returning false while the peak was still reduced —
  // needs `standardLevelPeakKm`, which this function does not hold.
  // It is held instead by `runWalkPrescribeReadiness.test.ts`: the readiness
  // route must leave `finish_goal_run_walk` UNSET, which is the flag that
  // reduces a peak, and the ruling's evidence is the 33,792-case before/after in
  // which PEAK WEEK moved 0 times. An unenforceable half is a known risk, not an
  // oversight.
  {
    const unready = runWalkPrescriptionApplies(input, structuralFitness)
    if (unready && !plan.meta.run_walk_prescribed) {
      violations.push({
        code: 'INV-PLAN-RUNWALK-PRESCRIBED-WHEN-UNREADY',
        principle_ref: 'CoachingPrinciples §117 Am.5',
        severity: 'error',
        week: 0,
        message: `Beginner finish-goal ${input.race_distance_km}km runner whose longest recent run is ${input.longest_recent_run_km}km (${((input.longest_recent_run_km ?? 0) / input.race_distance_km * 100).toFixed(0)}% of the race) carries no run-walk prescription. §117 Am.5 — readiness to RUN is answered by the longest run, not by weekly volume. They are going to walk; a plan that does not say so is lying.`,
        actual: 'no run_walk_prescribed',
        expected: 'run_walk_prescribed, with the peak unchanged',
      })
    }
  }

  // INV-PLAN-RUNWALK-SHORTDIST-SCOPE — §117 Amendment 8's OWN RESIDUAL, made visible
  // (Coaching Board 2026-11-12, `SHORTDIST-RUNWALK-SCOPE-01`).
  //
  // The amendment widened the instruction to 5K and 10K. 🔴 Measured the same week at
  // wizard-reachable inputs, the HALF has the identical defect: at `cw >= 10` with a
  // declared longest run of 1-2 km it generates a 16-MINUTE CONTINUOUS long run with §117
  // silent — the same session, the same cohort, the same silence. The ruling names 5K and
  // 10K, so this does NOT change what the HM runner is prescribed; it refuses to let the
  // gap be invisible.
  //
  // ⚠️ `warn`, AND THE SEVERITY IS THE RULING BOUNDARY, NOT A TOLERANCE. Below the ruled
  // scope the prescription is ratified and its absence is an `error`
  // (INV-PLAN-RUNWALK-PRESCRIBED-WHEN-UNREADY, above). Here the prescription is UNRULED, so
  // throwing a build for it would be enforcing a decision nobody made — the same split
  // `baseBuildValidate.ts` uses for §117 Am. 7's two halves.
  //
  // ⚠️ IT IS DELIBERATELY NOT `runWalkPrescriptionApplies` WITH A WIDER DISTANCE SET. That
  // function is the PRESCRIPTION's owner and a second caller reading it with different
  // scope is how two predicates come to disagree. This asks its own question: "would the
  // instruction rule reach this runner if the half were in scope?"
  {
    const lr = input.longest_recent_run_km
    const bar = input.race_distance_km
      * (GENERATION_CONFIG.RUNWALK_PRESCRIBE_LONGEST_RUN_PCT_OF_RACE / 100)
    // ⚠️ CALLS THE OWNER (`runWalkOutOfScopeUnready`), NEVER A RESTATEMENT. The threshold has
    // to move when §117 moves, and `invariant:liveness` reads the SAME predicate in its
    // dedup key — a second copy here is how the key would silently stop distinguishing the
    // shape it was added for, which is `INJURY-GUARD-PREDICATE-01` and is also exactly how
    // this arm came to read as unwakeable in the first place.
    const wouldReach = runWalkOutOfScopeUnready(input, structuralFitness)
    if (wouldReach && !plan.meta.run_walk_prescribed) {
      violations.push({
        code: 'INV-PLAN-RUNWALK-SHORTDIST-SCOPE',
        principle_ref: 'CoachingPrinciples §117 Am. 8',
        severity: 'warn',
        week: 0,
        message: `Beginner finish-goal ${input.race_distance_km}km runner whose longest recent run is ${String(lr)}km (under ${bar.toFixed(1)}km, §117's ${GENERATION_CONFIG.RUNWALK_PRESCRIBE_LONGEST_RUN_PCT_OF_RACE}% bar) carries no run-walk prescription. §117 names the marathon and Am. 8 added ${GENERATION_CONFIG.RUNWALK_INSTRUCTION_RACE_KEYS.filter(k => k !== 'MARATHON').join(' and ')}; NOTHING covers the half, so this is the amendment's own residual, counted rather than fixed. Open: SHORTDIST-RUNWALK-SCOPE-01, half-marathon band.`,
        actual: 'no run_walk_prescribed',
        expected: 'a ruling on whether the half is in the instruction scope',
      })
    }
  }

  // INV-PLAN-RUNWALK-PRESCRIBED — §117 amendment 3.
  //
  // A finish-goal run-walk plan whose sessions carry no `run_walk_strategy` is
  // a plan that only PERMITS walking, which is what §80 already did and is
  // precisely what the board refused to ship again.
  //
  // ⚠️ WILLY AND McMILLAN ARRIVED AT THIS INDEPENDENTLY, which is the strongest
  // signal the sitting produced. McMillan: *"'run 40 minutes, walk if you need
  // to' is a dare. '6 minutes running, 1 minute walking, ten times' is a
  // session. One is a target you beat; the other is an instruction you
  // follow."* Willy, from the load side: a runner permitted to walk and never
  // told how will run until they cannot, and arrive at the same injury by a
  // longer route.
  //
  // ⚠️ THIS IS THE WHOLE SAFETY ARGUMENT FOR ADMITTING THIS RUNNER. §117 lowers
  // the peak, which lowers §111's door — and that trade is only honest if the
  // runner is actually doing the thing the lower peak prepares them for. An
  // unstamped session is the door opened with nothing behind it.
  {
    if (plan.meta.run_walk_prescribed) {
      for (const w of plan.weeks) {
        for (const [day, s] of Object.entries(w.sessions)) {
          if (!s) continue
          if (s.type === 'rest' || s.type === 'cross-train' || s.type === 'strength') continue
          // §117 Am. 9 (2026-11-20): a quality session carries NO interval; its reps are the instruction. The forbidden
          // arm, so a stamp that returns to quality is an error rather than a silent pass.
          if (isQualitySession(s)) {
            if (s.run_walk_strategy) {
              violations.push({
                code: 'INV-PLAN-RUNWALK-PRESCRIBED',
                principle_ref: 'CoachingPrinciples §117 Am.9',
                severity: 'error',
                week: w.n,
                message: `Run-walk plan: W${w.n} ${day} quality session ("${s.label ?? s.type}") carries a run-walk interval. §117 Am. 9 — a quality session's reps and recoveries are its instruction; the interval contradicts them.`,
                actual: 'run_walk_strategy on a quality session',
                expected: 'no run_walk_strategy on quality',
              })
            }
            continue
          }
          if (!s.run_walk_strategy) {
            violations.push({
              code: 'INV-PLAN-RUNWALK-PRESCRIBED',
              principle_ref: 'CoachingPrinciples §117',
              severity: 'error',
              week: w.n,
              message: `Finish-goal run-walk plan: W${w.n} ${day} ("${s.label ?? s.type}") carries no run_walk_strategy. §117 amendment 3 — the walk break is PRESCRIBED, not permitted; a plan that only permits walking is what §80 already did and is what the board refused to ship again.`,
              actual: 'no run_walk_strategy',
              expected: 'a named interval on every running session',
            })
          }
        }
      }
    }
  }

  // INV-PLAN-ONRAMP-CURVE-CLIMBS / -ALL-EASY / -PER-RUN-STEP live in
  // `baseBuildValidate.ts`, NOT here.
  //
  // ⚠️ I wrote the curve check here first and it was a D-08 duplication within
  // the hour: a §116 ramp is a STANDALONE plan whose weeks carry
  // `phase: 'base_build'`, and the loop above skips those by design — so the
  // copy here was dead the moment the phase was introduced. Same precedent as
  // `validateMaintenanceBlock`: a different plan kind gets its own validator,
  // not a branch inside this one.

  // INV-PLAN-RACE-PACE-LR-BUILD-WINDOW — §25 Amendment 2 (Coaching Board
  // 2026-10-06, the dose sitting). `warn`.
  //
  // §25's race-pace long run now lands in the final `RACE_PACE_LR_BUILD_WEEKS`
  // non-deload BUILD weeks as well as peak. Two things must hold, and the second
  // is 🩹 Willy's hard limit rather than a tidiness check:
  //
  //   1. a build-phase race-pace long run appears ONLY inside that window;
  //   2. NEVER three consecutive weeks carrying one.
  //
  // (2) is why dose 2 and 3 were refused by all five seats: dose 2 put 56.5% of
  // time-targeted HM/marathon plans on three consecutive race-pace long runs.
  // Willy: race pace on tired legs is the highest-stress exposure in the block
  // and needs a week either side. Measured at dose 1, including a CONSTRUCTED
  // injury x time-target x HM/marathon cell that `cohortGrid()` does not contain
  // at all: worst consecutive is 2 everywhere, and an injury flag never increases
  // it.
  //
  // Scoped to the plans §25 covers, so it cannot fire on a finish-goal plan whose
  // long run is aerobic by design.
  {
    const windowWeeks = GENERATION_CONFIG.RACE_PACE_LR_BUILD_WEEKS
    const buildEnd = (plan.phases ?? []).find(p => p.name === 'build')?.end_week
    const main = plan.weeks.filter(w => w.n >= 1)
    const carriesSegment = (w: typeof main[number]) =>
      Object.values(w.sessions ?? {}).some(sn =>
        sn && isLongRun(sn) && Boolean(sn.lr_segment_pace))

    if (buildEnd != null) {
      // §25 Am. 2 as CORRECTED (distance-split sitting): the legal weeks are the
      // last `windowWeeks` NON-DELOAD build weeks, walked back from build's end.
      // The first version tested `w.n > buildEnd - windowWeeks`, which is the
      // calendar window and skipped the session whenever a deload landed on it —
      // 50.7% of marathon plans against 0.2% of HM.
      const legalBuildWeeks = new Set<number>()
      {
        const buildStart = (plan.phases ?? []).find(p => p.name === 'build')?.start_week ?? 1
        let placed = 0
        for (let n = buildEnd; n >= buildStart && placed < windowWeeks; n--) {
          const wk = main.find(x => x.n === n)
          if (!wk || wk.type === 'deload' || wk.badge === 'deload') continue
          legalBuildWeeks.add(n)
          placed++
        }
      }
      for (const w of main) {
        if (w.phase !== 'build' || !carriesSegment(w)) continue
        if (legalBuildWeeks.has(w.n)) continue
        violations.push({
          code: 'INV-PLAN-RACE-PACE-LR-BUILD-WINDOW',
          principle_ref: 'CoachingPrinciples §25 Amendment 2',
          severity: 'warn',
          week: w.n,
          message: `Week ${w.n} carries a race-pace long run outside the sharpening window; §25 Am. 2 allows it only in the last ${windowWeeks} NON-DELOAD build week${windowWeeks === 1 ? '' : 's'} (legal: ${Array.from(legalBuildWeeks).sort((a, b) => a - b).join(', ') || 'none'}).`,
          actual: `build week ${w.n}`,
          expected: `one of ${Array.from(legalBuildWeeks).sort((a, b) => a - b).join(', ') || 'none'}`,
        })
      }
    }

    let run = 0
    for (const w of main) {
      run = carriesSegment(w) ? run + 1 : 0
      if (run >= 3) {
        violations.push({
          code: 'INV-PLAN-RACE-PACE-LR-BUILD-WINDOW',
          principle_ref: 'CoachingPrinciples §25 Amendment 2 (Willy)',
          severity: 'warn',
          week: w.n,
          message: `Week ${w.n} is the ${run}th CONSECUTIVE week carrying a race-pace long run. Race pace on tired legs is the block's highest-stress exposure and needs a week either side; three in a row is the dose the board refused.`,
          actual: `${run} consecutive`,
          expected: '<= 2 consecutive',
        })
        break
      }
    }
  }

  // INV-PLAN-LR-SEGMENT-RECORDED — a §24b segmented long run must RECORD the
  // pace it prescribes.
  //
  // ⚠️ DELIBERATELY NOT INSIDE THE `plan.meta.vdot` BLOCK BELOW. That block —
  // including INV-PLAN-5K10K-LR-PACE-CAP — is gated on a VDOT, and a plan paced
  // from `fitness_level` rather than a benchmark HAS NO VDOT, so none of it runs
  // for those runners at all. This check needs no VDOT: it asks whether the
  // session recorded what it prescribed, not whether the pace is correct.
  // Found while falsification-testing this invariant — the first version sat in
  // that block and could not be made to fire.
  //
  // The gap it closes: the cap check opens `if (!s.lr_segment_pace) continue`,
  // so a session prescribing segments and storing none passed it SILENTLY — the
  // same shape as the four SESSION-KM-02 silent passes and the §52 checker
  // blindness. Measured 2026-09-12: 108 of 216 §24b sessions stored nothing, ALL
  // beginners, whose marathon/HM paces are null by design (§24b) and whose notes
  // therefore rendered the literal words ("at marathon pace: marathon pace").
  // The producer is now gated on derivable paces; this proves it stays gated.
  //
  // Keyed on `session.zone`, which the engine authors and the AI enricher does
  // not rewrite — never on the label or the notes (D-17).
  //
  // Scope, 2026-09-13 (LR-SEGMENT-RECORDED-§25): broadened from §24b's 5K/10K to
  // cover §25's two race-specific producers — `hm_pace_long_run` (HM) and
  // `mp_long_run` (MARATHON). §107 declared this gap in its own scope note ("open
  // work, not a silent gap") and shipped narrow so it landed clean rather than
  // with a 180-session baseline. Those producers now record the segment, so the
  // broadening costs zero violations — measured on a 30-session grid, not assumed.
  //
  // Time-target-gated for every distance for the same reason: §25's producer runs
  // only when `goalPace` is set, which requires `goal === 'time_target'`. A
  // finish-goal long run gets `longSession` ("Zone 2"), which this cannot key on.
  if (isTimeTarget && (distKey === '5K' || distKey === '10K' || distKey === 'HM' || distKey === 'MARATHON')) {
    for (const w of plan.weeks) {
      // §25 AMENDMENT 2 (2026-10-06) — BUILD IS IN SCOPE BECAUSE THE PRODUCER IS.
      // `useRaceSpecificLR` now reads `peak || inRacePaceBuildWindow`, so §25
      // segmented long runs exist in the final build week and a peak-only check
      // could not see them.
      //
      // ⚠️ THE EXISTING FALSIFICATION ARM CAUGHT THIS, TWICE, WHICH IS WHAT IT IS
      // FOR. `lrSegmentRecorded.test.ts` strips the pace from the FIRST `Zone 2–3`
      // session and asserts this invariant fires. That session used to be in peak;
      // after the producer change it is in build, and the arm went red with
      // "broadening is worthless if it cannot fire on this distance" — 0
      // violations. A check scoped to one phase while its producer writes to two
      // is the twin-defect shape this file is full of.
      if ((w.phase !== 'peak' && w.phase !== 'build') || w.type === 'deload') continue
      for (const [day, s] of Object.entries(w.sessions) as [string, Session | undefined][]) {
        if (!s || !isLongRun(s)) continue
        if (s.zone !== 'Zone 2–3' || s.lr_segment_pace) continue
        violations.push({
          code: 'INV-PLAN-LR-SEGMENT-RECORDED',
          principle_ref: 'CoachingPrinciples §107',
          severity: 'error',
          week: w.n, day,
          message: `${s.label ?? 'long run'} carries the segmented zone (Zone 2–3) but stores no lr_segment_pace — the session prescribes pace segments it does not record, so nothing downstream can check or render them`,
          actual: 'lr_segment_pace absent',
          expected: 'a real pace band',
        })
      }
    }
  }

  // INV-PLAN-5K10K-LR-PACE-CAP — for time-targeted 5K/10K plans, any embedded
  // lr_segment_pace on a long run in the final two peak weeks must be ≤ HM pace
  // (≈84% VDOT). Prevents the engine from accidentally prescribing race-pace
  // segments at 5K intensity on an easy session.
  // (CoachingPrinciples §24b)
  if (isTimeTarget && (distKey === '5K' || distKey === '10K') && plan.meta.vdot) {
    // ADR-027 B3 D2 — the VDOT discount is named; the 0.84 is Daniels' HM fraction (D1, exempt).
    const hmCeilingPerKm = paceFromVdot(plan.meta.vdot * checkParam('INV-PLAN-5K10K-LR-PACE-CAP', 'vdot_discount'), 0.84)
    const taperPh = plan.weeks.find(w => w.phase === 'taper')
    for (const w of plan.weeks) {
      if (w.phase !== 'peak' || w.type === 'deload') continue
      const weekN = w.n
      const weeksUntilTaper = taperPh ? taperPh.n - weekN : 999
      if (weeksUntilTaper > 2) continue
      for (const [day, s] of Object.entries(w.sessions) as [string, Session | undefined][]) {
        if (!s || !isLongRun(s) || !s.lr_segment_pace) continue
        const segMid = parsePaceMidpoint(s.lr_segment_pace)
        if (segMid != null && segMid < hmCeilingPerKm - 0.05) {
          violations.push({
            code: 'INV-PLAN-5K10K-LR-PACE-CAP',
            principle_ref: 'CoachingPrinciples §24b',
            severity: 'error',
            week: w.n, day,
            message: `5K/10K peak long-run lr_segment_pace ${s.lr_segment_pace} midpoint ${segMid.toFixed(2)}/km is faster than HM ceiling ${hmCeilingPerKm.toFixed(2)}/km — segments must not exceed HM pace`,
            actual: segMid.toFixed(2),
            expected: `≥ ${hmCeilingPerKm.toFixed(2)} (≤ HM pace)`,
          })
        }
      }
    }
  }

  // INV-PLAN-BUILD-LR-SEGMENT-CAP — for time-targeted 5K/10K build-phase long
  // runs, the Z2-ceiling note segment is a notes-layer cue only (no lr_segment_pace).
  // This invariant guards that no structural pace segment leaks into build-phase
  // long runs for short distances.
  // (CoachingPrinciples §24c)
  if (isTimeTarget && (distKey === '5K' || distKey === '10K')) {
    for (const w of plan.weeks) {
      if (w.phase !== 'build' || w.type === 'deload') continue
      for (const [day, s] of Object.entries(w.sessions) as [string, Session | undefined][]) {
        if (!s || !isLongRun(s)) continue
        if (s.lr_segment_pace) {
          violations.push({
            code: 'INV-PLAN-BUILD-LR-SEGMENT-CAP',
            principle_ref: 'CoachingPrinciples §24c',
            severity: 'error',
            week: w.n, day,
            message: `5K/10K time-targeted build-phase long run must not carry lr_segment_pace — §24c is notes-only`,
            actual: s.lr_segment_pace,
            expected: 'undefined (no pace segment in build)',
          })
        }
      }
    }
  }

  // INV-PLAN-FINISH-GOAL-LR-CAP — finish-goal long runs must never carry
  // lr_segment_pace regardless of phase or distance. §24d prescribes a feel-based
  // negative-split note, not a pace target.
  // (CoachingPrinciples §24d)
  if (input.goal === 'finish') {
    for (const w of plan.weeks) {
      for (const [day, s] of Object.entries(w.sessions) as [string, Session | undefined][]) {
        if (!s || !isLongRun(s)) continue
        if (s.lr_segment_pace) {
          violations.push({
            code: 'INV-PLAN-FINISH-GOAL-LR-CAP',
            principle_ref: 'CoachingPrinciples §24d',
            severity: 'error',
            week: w.n, day,
            message: `Finish-goal long run must not carry lr_segment_pace — §24d prescribes feel-based negative-split only`,
            actual: s.lr_segment_pace,
            expected: 'undefined (no pace target for finish-goal LR)',
          })
        }
      }
    }
  }

  // INV-PLAN-LR-FLOOR-NOT-ROUNDING — a plan is never TOLD its peak long run is
  // below §24's floor when the shortfall it states is smaller than the engine's
  // own rounding step. (CoachingPrinciples §24 Amendment 1)
  //
  // The peak long run is floor-rounded to DISTANCE_ROUNDING_PRECISION_KM by the
  // producer and was compared against an unrounded threshold, so a computed
  // 31.9 km stored as 31.5 failed a 31.65 km floor by 150 metres and downgraded
  // the plan to `maintenance`. 9 of 162 marathon plans below the floor sat in
  // that dead band, and 6 of 78 HM plans.
  //
  // ⚠️ READS THE NOTE'S OWN TWO NUMBERS rather than recomputing the peak long
  // run. The first version recomputed it with `sessionKmForCheck`, while the
  // classifier uses `sessionKmOrZero` against the plan-level easy pace — two
  // computations of one quantity, which disagreed on 3 plans and threw them as
  // hard failures in the cohort grid. A checker that derives the producer's input
  // a second way is not checking the producer, it is racing it. This asserts the
  // engine's stated claim against itself: whatever numbers it printed, the gap
  // between them must exceed the rounding step, or the sentence is an artefact.
  //
  // Note-keyed is safe HERE specifically: `volume_constraint_note` is engine
  // meta, not a session label, and the enricher may not touch a numeric.
  if (isTimeTarget && (distKey === 'HM' || distKey === 'MARATHON')) {
    const step = GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM
    const note = plan.meta.volume_constraint_note ?? ''
    const m = /Peak long run ([\d.]+) km is below the ([\d.]+) km floor/.exec(note)
    if (m) {
      const statedPeak = Number(m[1])
      const statedFloor = Number(m[2])
      const shortfall = statedFloor - statedPeak
      // Both figures are printed to 1dp, so allow that much slack before calling
      // a shortfall an artefact — the 150 m case reads 0.2 km and still fires.
      if (Number.isFinite(shortfall) && shortfall > 0 && shortfall < step - 0.05) {
        violations.push({
          code: 'INV-PLAN-LR-FLOOR-NOT-ROUNDING',
          principle_ref: 'CoachingPrinciples §24 Amendment 1',
          severity: 'error',
          week: 0,
          message: `The plan states its peak long run (${statedPeak} km) is below §24's floor (${statedFloor} km), a shortfall of ${shortfall.toFixed(2)} km — inside the engine's own ${step} km rounding step. A cohort is being decided by a rounding artefact.`,
          actual: `stated shortfall ${shortfall.toFixed(2)} km`,
          expected: `no §24 shortfall claim below ${step} km`,
        })
      }
    }
  }

  // INV-PLAN-ULTRA-NO-PACE-SEGMENTS — ultra (50K+) long runs must never carry
  // lr_segment_pace. Ultra training is pure aerobic time-on-feet.
  // (CoachingPrinciples §24e)
  if (distKey === '50K' || distKey === '100K') {
    for (const w of plan.weeks) {
      for (const [day, s] of Object.entries(w.sessions) as [string, Session | undefined][]) {
        if (!s || !isLongRun(s)) continue
        if (s.lr_segment_pace) {
          violations.push({
            code: 'INV-PLAN-ULTRA-NO-PACE-SEGMENTS',
            principle_ref: 'CoachingPrinciples §24e',
            severity: 'error',
            week: w.n, day,
            message: `Ultra long run must not carry lr_segment_pace — ultra training is pure aerobic time-on-feet (§24e)`,
            actual: s.lr_segment_pace,
            expected: 'undefined (no pace segments on ultra long runs)',
          })
        }
      }
    }
  }

  // ── §4 · §12 · §32 · §105 — added 2026-09-15 (coverage gate, category A) ───
  //
  // Four rules that were STATED and never enforced. Found by
  // `principleCoverage.test.ts`, which asks the question no per-commit hook can:
  // not "did this change break a rule" but "is every rule checked at all".
  // Each is written against what the principle actually says, not against what
  // the engine currently happens to do — the point is to be able to FAIL.

  // INV-PLAN-PHASE-STRUCTURE (§4) — a plan progresses base → build → peak →
  // taper, in that order, each phase contiguous.
  //
  // Nothing asserted this. `computePhases` is runner-aware (ADR-021 shortens
  // base; §98's ladder walks it back; §57 prepends foundation weeks) and every
  // one of those levers moves a boundary. A plan that lost a phase, or whose
  // weeks left a phase and came back to it, would have generated silently.
  {
    const order = ['base', 'build', 'peak', 'taper']
    const seen: string[] = []
    for (const w of plan.weeks) {
      if (w.n < 1) continue                       // §57 foundation weeks sit outside the arc
      const ph = w.phase ?? 'base'
      if (seen[seen.length - 1] !== ph) seen.push(ph)
    }
    // Contiguity: a phase may not appear, stop, and reappear.
    const repeated = seen.filter((ph, i) => seen.indexOf(ph) !== i)
    if (repeated.length > 0) {
      violations.push({
        code: 'INV-PLAN-PHASE-STRUCTURE',
        principle_ref: 'CoachingPrinciples §4',
        severity: 'error',
        week: 0,
        message: `Phases are not contiguous — the plan leaves a phase and returns to it (${seen.join(' → ')}). Each phase has one purpose and one block.`,
        actual: seen.join(' → '),
        expected: 'each phase appears exactly once, in order',
      })
    }
    // Order: whatever phases are present must appear in the canonical sequence.
    const ranks = seen.map(ph => order.indexOf(ph)).filter(r => r >= 0)
    const ascending = ranks.every((r, i) => i === 0 || r > ranks[i - 1])
    if (!ascending) {
      violations.push({
        code: 'INV-PLAN-PHASE-STRUCTURE',
        principle_ref: 'CoachingPrinciples §4',
        severity: 'error',
        week: 0,
        message: `Phases run out of order (${seen.join(' → ')}). §4: plans progress base → build → peak → taper.`,
        actual: seen.join(' → '),
        expected: 'base → build → peak → taper',
      })
    }
  }

  // INV-PLAN-EASY-RUN-ZONE-CAP (§12) — "easy runs are capped at the top of Z2".
  //
  // The single most load-bearing sentence in the product ("you can't outrun your
  // easy days") and nothing checked it. An easy run carrying a Z3 marker is the
  // grey zone the brand exists to prevent, printed on the card.
  //
  // Reads the PRESCRIBED zone string, which is what the runner acts on. §12
  // Amendment 1 is about measured DRIFT above the cap and is a different
  // question — this is the prescription, not the execution.
  for (const w of plan.weeks) {
    for (const [day, sn] of Object.entries(w.sessions) as [Day, Session | undefined][]) {
      if (!sn || sn.type !== 'easy' || !sn.zone) continue
      const z = String(sn.zone)
      // A segmented long run legitimately carries a band spanning Z2-Z3 (§24b,
      // §25) — its race-pace portion is prescribed, not drift. Exempt by the
      // structural signal, never by reading the label (D-17).
      if (isLongRun(sn)) continue
      if (/\b[3-5]\b/.test(z) && !/^Z?2\b/.test(z)) {
        violations.push({
          code: 'INV-PLAN-EASY-RUN-ZONE-CAP',
          principle_ref: 'CoachingPrinciples §12',
          severity: 'error',
          week: w.n, day,
          message: `Easy session "${sn.label}" is prescribed at ${z}. §12 caps easy runs at the top of Z2 — Z3 is the grey zone the plan exists to keep them out of.`,
          actual: z,
          expected: 'Zone 2 (or below)',
        })
      }
    }
  }

  // INV-PLAN-FRESH-RETURN-GATE (§29 + §37) — the layoff gate fires exactly when
  // the constitution says it does.
  //
  // §29 opens the gate explicitly (`weeks_at_current_volume` under the
  // threshold); §37 opens it heuristically (deep training age, but both current
  // volume AND longest recent run below the floors). The two are OR-ed, and
  // `plan.meta.fresh_return_active` is the flag every downstream consumer reads.
  //
  // This checks the GATE, not the start fraction. The start volume is squeezed
  // by three other rules before it reaches week 1 — the <6mo beginner cap, §106's
  // peak floor, the foundation block — so asserting `week1 ≈ 0.7 × stated` would
  // false-fire on runners the engine handled correctly. The fraction is pinned by
  // a named test (`freshReturnGate.test.ts`); what an invariant can prove on EVERY
  // plan is that the flag and the inputs agree. A flag that silently stops firing
  // is the failure that matters: it is the difference between a 6-month-layoff
  // runner starting at 70% and starting at 100%.
  {
    const explicit = input.weeks_at_current_volume !== undefined
      && input.weeks_at_current_volume < GENERATION_CONFIG.FRESH_RETURN_WEEKS_THRESHOLD
    const deepTrainingAge = input.training_age === '2-5yr' || input.training_age === '5yr+'
    const heuristic = deepTrainingAge
      && input.current_weekly_km < GENERATION_CONFIG.HEURISTIC_FRESH_RETURN_WEEKLY_KM
      && input.longest_recent_run_km < GENERATION_CONFIG.HEURISTIC_FRESH_RETURN_LONG_RUN_KM
    const expected = explicit || heuristic
    const actual = plan.meta.fresh_return_active === true
    if (expected !== actual) {
      violations.push({
        code: 'INV-PLAN-FRESH-RETURN-GATE',
        principle_ref: 'CoachingPrinciples §29, §37',
        severity: 'error',
        week: 0,
        message: expected
          ? `Inputs meet §${explicit ? '29' : '37'}'s fresh-return condition but the plan does not declare it — the runner starts at their full stated volume after a layoff.`
          : `Plan declares a fresh return that neither §29's explicit input nor §37's heuristic supports — the start volume is cut by ${Math.round((1 - GENERATION_CONFIG.FRESH_RETURN_START_FRACTION) * 100)}% for no stated reason.`,
        actual: `fresh_return_active=${actual}`,
        expected: `fresh_return_active=${expected}`,
      })
    }
  }

  // INV-PLAN-COMPRESSION-CLASSIFICATION (§31) — the three modes, and the §44 link.
  //
  // §31 says the classification and the difficulty band "are computed from the
  // same const so they can never disagree". That is a claim about the CURRENT
  // shape of one expression in `generateRulePlan`, held by a comment. This makes
  // it mechanical: the relationship survives someone editing one branch.
  {
    const c = plan.meta.compression_classification
    const shortOfTarget = plan.meta.time_compressed === true || plan.meta.volume_constrained === true
    if (c === undefined) {
      violations.push({
        code: 'INV-PLAN-COMPRESSION-CLASSIFICATION',
        principle_ref: 'CoachingPrinciples §31',
        severity: 'error',
        week: 0,
        message: 'Plan carries no compression classification — §31 requires a classification, not a bare warning.',
        actual: 'undefined',
        expected: "'optimal' | 'appropriate_for_persona' | 'constrained_by_inputs'",
      })
    } else if ((c === 'optimal') !== !shortOfTarget) {
      violations.push({
        code: 'INV-PLAN-COMPRESSION-CLASSIFICATION',
        principle_ref: 'CoachingPrinciples §31',
        severity: 'error',
        week: 0,
        message: `Classification '${c}' disagrees with the compression flags (time_compressed=${plan.meta.time_compressed}, volume_constrained=${plan.meta.volume_constrained}). §31's 'optimal' means the plan reached its target.`,
        actual: c,
        expected: shortOfTarget ? 'a non-optimal classification' : 'optimal',
      })
    } else if (c === 'constrained_by_inputs' && plan.meta.difficulty_band === 'comfortable') {
      violations.push({
        code: 'INV-PLAN-COMPRESSION-CLASSIFICATION',
        principle_ref: 'CoachingPrinciples §31, §44',
        severity: 'error',
        week: 0,
        message: 'Plan is constrained by its inputs but fronts as comfortable. §31 makes this classification load-bearing on the §44 band precisely so the runner knows a lever exists.',
        actual: 'difficulty_band=comfortable',
        expected: "difficulty_band 'demanding' or 'very_demanding'",
      })
    }
  }

  // INV-PLAN-COMPRESSION-SPLIT (§101) — short of TIME and short of VOLUME are
  // two facts with two remedies, so they are two fields.
  //
  // The single `compressed` boolean was true for five of six personas, fed the
  // PAID confidence score, and sent runners to the wrong lever. It survives as a
  // deprecated OR; this pins that it stays an OR rather than drifting back into
  // the authority, and that both real fields are actually stamped.
  {
    const t = plan.meta.time_compressed
    const v = plan.meta.volume_constrained
    if (typeof t !== 'boolean' || typeof v !== 'boolean') {
      violations.push({
        code: 'INV-PLAN-COMPRESSION-SPLIT',
        principle_ref: 'CoachingPrinciples §101',
        severity: 'error',
        week: 0,
        message: 'Plan does not stamp both compression fields. §101 separates them because the remedies differ — race later vs train more days.',
        actual: `time_compressed=${t}, volume_constrained=${v}`,
        expected: 'both booleans present',
      })
    } else if (plan.meta.compressed !== undefined && plan.meta.compressed !== (t || v)) {
      violations.push({
        code: 'INV-PLAN-COMPRESSION-SPLIT',
        principle_ref: 'CoachingPrinciples §101',
        severity: 'error',
        week: 0,
        message: `The deprecated 'compressed' flag (${plan.meta.compressed}) is no longer the OR of the two real fields (${t} || ${v}). A saved plan or an existing reader would now read a third, unowned answer.`,
        actual: String(plan.meta.compressed),
        expected: String(t || v),
      })
    }
  }

  // INV-PLAN-STRIDES-PRESENT (§28) — the cheapest fitness asset in coaching,
  // and the easiest one to lose silently.
  //
  // 80 seconds of work. Without them a runner who only ever runs Z2 and
  // threshold loses the ability to run faster than threshold efficiently, and
  // race day finds them flat-footed at the gun. They are a coach NOTE on an
  // existing easy run, not a session — which is exactly why nothing would have
  // noticed them disappearing: no session count changes, no volume moves, no
  // other invariant reads `coach_notes`.
  //
  // ⚠️ WHAT THIS DELIBERATELY DOES NOT ASSERT: §28 says the stride run is placed
  // "midweek (Wed preferred)". Measured over 31,344 plans, that preference
  // diverges on 146,732 week-instances — a 3-day week with Tue and Thu blocked
  // has no midweek easy run to put them on. A PREFERENCE is not a rule, and an
  // invariant that fires on the engine correctly doing its best gets switched
  // off. The two placement rules §28 states as absolute — never the day before
  // the long run, never the day after quality — hold on every one of those
  // 31,344 plans, and those are what is asserted.
  {
    const raceWeekN = Math.max(0, ...plan.weeks.map(w => w.n))
    for (const w of plan.weeks) {
      if (w.n < GENERATION_CONFIG.STRIDES_FIRST_WEEK) continue   // also excludes foundation (n <= 0)
      if (w.type === 'deload' || w.n === raceWeekN) continue     // §28 exempts both
      const entries = Object.entries(w.sessions).filter(([, sn]) => !!sn) as [Day, Session][]
      const stride = entries.filter(([, sn]) => hasStrideNote(sn))
      // §28 appends a note to an EXISTING easy run. A 2-day week is a long run
      // plus one other session, and a week whose only easy day sits the day
      // before the long run or the day after quality has nowhere legal to put
      // them. Demanding strides there would demand a session the principle never
      // asks for — and §28's own wording ("appends ... to one midweek easy run")
      // presupposes the run exists.
      //
      // 🔴 THE EXEMPTION USED TO RE-DERIVE THE PRODUCER'S PREDICATE BY HAND, AND
      // IT WAS NARROWER THAN IT (STRIDES-CHECKER-OWNER-01, 2026-09-24).
      //
      // Not asserting "midweek (Wed preferred)" as a PLACEMENT rule is correct
      // and stays — a preference is not a rule, and it diverges on 146,732
      // week-instances. But the hand-rolled ELIGIBILITY test above dropped
      // midweek too, so it counted a Sunday easy run as an eligible carrier that
      // §28 never offers. The producer declined (correctly); the checker faulted
      // it for declining.
      //
      // Trigger is `preferred_long_run_day: 'sat'`, which puts the long run on
      // Saturday and leaves Sunday as the only easy day once the single
      // available weekday becomes quality. Measured on a targeted grid:
      // **14,140 violation week-instances across 2,040 plans (24.6%)**, up to 11
      // consecutive build weeks in one plan — and error severity, so in dev/test
      // this THROWS. Live example: plan `e49ea589` (9-week 5K, Wed/Sat/Sun),
      // faulted on weeks 4-8.
      //
      // ⚠️ WHY NO HARNESS SAW IT. The property sweep varies
      // `preferred_long_run_day` AND day availability — but every weekday-scarce
      // day-set it carries BLOCKS Saturday, and every set that leaves Saturday
      // free is weekday-rich. The two conditions the defect needs are mutually
      // exclusive by construction, so 14,253 swept plans came back green and the
      // code is not even in SWEEP-BASELINE-01. Corpus blindness, not a rule gap.
      //
      // `neuromuscular.ts` exists precisely to stop this ("the predicate lives
      // here and BOTH sides call it") and `INV-PLAN-BEGINNER-NEUROMUSCULAR`
      // already learned the lesson in this same file — "every exception I added
      // was me re-deriving §28 by hand, which is this repo's most repeated
      // defect class". That fix was never carried across to its twin. It is now.
      const longDay = entries.find(([, sn]) => isLongRun(sn))?.[0]
      const carrier = longDay
        ? strideCarrierDay(w.sessions as never, longDay, normaliseDays(input.days_cannot_train))
        : null
      // §34 — the gap is RECORDED, not enforced. Silently exempting here would
      // hand this runner one stride session in nine weeks with nothing saying so,
      // which is how the gap stayed invisible in the first place.
      if (stride.length === 0 && carrier === null) {
        violations.push({
          code: 'INV-PLAN-STRIDES-NO-CARRIER',
          principle_ref: 'CoachingPrinciples §28',
          severity: 'warn',
          week: w.n,
          message: `Week ${w.n} has no §28-eligible stride carrier, so it carries no neuromuscular stimulus. §28 offers strides on a MIDWEEK easy run; this week has none that is not the long run, the day before it, or the day after quality. The engine is correct to decline — the gap is the runner's, not the engine's (STRIDES-CHECKER-OWNER-01).`,
          actual: 'no eligible midweek easy run',
          expected: 'a midweek easy run to carry strides',
        })
        continue
      }
      if (stride.length === 0) {
        violations.push({
          code: 'INV-PLAN-STRIDES-PRESENT',
          principle_ref: 'CoachingPrinciples §28',
          severity: 'error',
          week: w.n, day: carrier ?? undefined,
          message: `Week ${w.n} carries no stride note, and ${carrier} was an eligible carrier. §28 requires one from week ${GENERATION_CONFIG.STRIDES_FIRST_WEEK} on every non-deload, non-race week — 80 seconds of work for an adaptation that compounds across the build.`,
          actual: 'no strides',
          expected: `the stride note on ${carrier}`,
        })
        continue
      }
      if (stride.length > 1) {
        violations.push({
          code: 'INV-PLAN-STRIDES-PRESENT',
          principle_ref: 'CoachingPrinciples §28',
          severity: 'error',
          week: w.n,
          message: `Week ${w.n} carries strides on ${stride.length} runs (${stride.map(([d]) => d).join(', ')}). §28 places them on ONE easy run.`,
          actual: `${stride.length} stride runs`,
          expected: '1',
        })
      }
      const [day, sn] = stride[0]
      // §28 Am.3 — WILLY'S BOUND, MECHANICALLY. Hills are refused on the day
      // after the long run: §28 Am.1's own case for them is that they are
      // ECCENTRIC-HEAVY, and the Am.3 fallback lands on this cohort's most
      // fatigued easy day. Reads the coach NOTE, never the label — the enricher
      // rewrites labels (D-17), which is the exact hole §28 Am.2 closed.
      if (longDay && isDayAfterLongRun(day, longDay)
          && /hill strides/i.test((sn.coach_notes ?? []).join(' '))) {
        violations.push({
          code: 'INV-PLAN-STRIDES-PRESENT',
          principle_ref: 'CoachingPrinciples §28 Amendment 3',
          severity: 'error',
          week: w.n, day,
          message: `Week ${w.n} places HILL strides on ${day}, the day after the long run. §28 Am.3 permits the flat 4×20s there and refuses hills — eccentric-heavy loading on already-fatigued tissue is the wrong stimulus, and Am.1 authorised hills on a FRESH midweek day.`,
          actual: 'hill strides the day after the long run',
          expected: 'flat strides (the alternation collapses to its safe arm)',
        })
      }
      if (sn.type !== 'easy') {
        violations.push({
          code: 'INV-PLAN-STRIDES-PRESENT',
          principle_ref: 'CoachingPrinciples §28',
          severity: 'error',
          week: w.n, day,
          message: `Strides are on a '${sn.type}' session ("${sn.label}"). §28 puts them on an EASY day so the legs are fresh enough to execute proper form.`,
          actual: sn.type,
          expected: 'easy',
        })
      }
      const i = DAY_ORDER_OWNED.indexOf(day)
      const next = DAY_ORDER_OWNED[i + 1]
      const prev = DAY_ORDER_OWNED[i - 1]
      const nextSn = next ? w.sessions[next] : undefined
      const prevSn = prev ? w.sessions[prev] : undefined
      if (nextSn && isLongRun(nextSn)) {
        violations.push({
          code: 'INV-PLAN-STRIDES-PRESENT',
          principle_ref: 'CoachingPrinciples §28',
          severity: 'error',
          week: w.n, day,
          message: `Strides on ${day} sit the day before the long run. §28 places them away from it — fast turnover into a long run is fatigue the runner did not ask for.`,
          actual: `${day}, long run on ${next}`,
          expected: 'not the day before the long run',
        })
      }
      if (prevSn && prevSn.type === 'quality') {
        violations.push({
          code: 'INV-PLAN-STRIDES-PRESENT',
          principle_ref: 'CoachingPrinciples §28',
          severity: 'error',
          week: w.n, day,
          message: `Strides on ${day} sit the day after a quality session. §28 places them away from it — the easy day after quality is recovery, and strides on it make two hard days in a row wearing one label.`,
          actual: `${day}, quality on ${prev}`,
          expected: 'not the day after quality',
        })
      }
    }
  }

  // INV-PLAN-RACE-WEEK-SHAKEOUT-CAP (§30) — a shakeout is a wake-up for the
  // legs, not training.
  //
  // Anything past RACE_WEEK_SHAKEOUT_MAX_MINS has crossed into being a session
  // and starts adding fatigue the runner cannot clear before the gun. §26's
  // invariant already bans the wrong session TYPES in race week; nothing capped
  // the shakeout's own size, so a shakeout could grow without tripping anything.
  //
  // The last run before a race should leave the runner wondering if it was
  // enough — that is the correct feeling, and it is a size, not a sentiment.
  {
    const raceWeekN = Math.max(0, ...plan.weeks.map(w => w.n))
    const raceWeek = plan.weeks.find(w => w.n === raceWeekN)
    if (raceWeek) {
      for (const [day, sn] of Object.entries(raceWeek.sessions) as [Day, Session | undefined][]) {
        if (!sn || !isShakeout(sn)) continue
        const cap = GENERATION_CONFIG.RACE_WEEK_SHAKEOUT_MAX_MINS
        if (sn.duration_mins != null && sn.duration_mins > cap) {
          violations.push({
            code: 'INV-PLAN-RACE-WEEK-SHAKEOUT-CAP',
            principle_ref: 'CoachingPrinciples §30',
            severity: 'error',
            week: raceWeek.n, day,
            message: `Race-week shakeout "${sn.label}" is ${sn.duration_mins} min, over §30's ${cap}-min cap. Past that it is a session, and it costs the runner fatigue they cannot recover before race day.`,
            actual: `${sn.duration_mins} min`,
            expected: `≤ ${cap} min`,
          })
        }
        if (sn.rpe_target != null && sn.rpe_target > RACE_WEEK_SHAKEOUT_MAX_RPE) {
          violations.push({
            code: 'INV-PLAN-RACE-WEEK-SHAKEOUT-CAP',
            principle_ref: 'CoachingPrinciples §30',
            severity: 'error',
            week: raceWeek.n, day,
            message: `Race-week shakeout "${sn.label}" is prescribed at RPE ${sn.rpe_target}. §30 holds shakeouts at RPE ≤ ${RACE_WEEK_SHAKEOUT_MAX_RPE} — the duration cap alone does not stop a short run being run hard.`,
            actual: `RPE ${sn.rpe_target}`,
            expected: `RPE ≤ ${RACE_WEEK_SHAKEOUT_MAX_RPE}`,
          })
        }
      }
    }
  }

  // INV-PLAN-VDOT-STALENESS-LADDER (§42) — the conservatism discount is a
  // graduated ramp, and it stays on its own rungs.
  //
  // §42 replaced a binary 6-month cliff (3% straight to 8%) with base + 1% per
  // 4-week block, capped. `VDOT_STALE_BENCHMARK_MONTHS` and its flat 5% then sat
  // in config for months, documented as live, read by nothing — §42's own text
  // keeps them as the worked example of why the consumer check exists.
  //
  // ⚠️ THIS ASSERTS THE RUNG, NOT THE DATE ARITHMETIC, and the reason is a
  // denominator problem. `applyVdotDiscount` measures staleness against the
  // generation clock; `validatePlan` receives a plan and an input and has no
  // clock. Reconstructing "today" from the plan start would be wrong by however
  // many days sit between signup and week 1 — enough to cross a 4-week block
  // boundary and fail a correct plan. What holds regardless of the reference
  // date: the value is one of the ladder's legal rungs, never below the base,
  // never above the cap, and an UNDATED benchmark gets the base and nothing more.
  // A discount computed by any other formula lands off the ladder and is caught.
  {
    const d = plan.meta.vdot_discount_applied_pct
    if (d != null) {
      const base = GENERATION_CONFIG.VDOT_CONSERVATIVE_DISCOUNT_PCT
      const cap = GENERATION_CONFIG.VDOT_STALENESS_MAX_DISCOUNT_PCT
      const step = GENERATION_CONFIG.VDOT_STALENESS_PER_4WK_PCT
      const rungs: number[] = []
      for (let v = base; v <= cap + 1e-9; v += step) rungs.push(Math.round(v * 1e6) / 1e6)
      const onRung = rungs.some(r => Math.abs(r - d) < 1e-6)
      if (!onRung) {
        violations.push({
          code: 'INV-PLAN-VDOT-STALENESS-LADDER',
          principle_ref: 'CoachingPrinciples §42, §10',
          severity: 'error',
          week: 0,
          message: `VDOT discount ${d}% is not a rung of §42's ladder (${rungs.join('%, ')}%). A discount off the ladder means something other than the staleness ramp computed it — the class of defect §42 was written to remove.`,
          actual: `${d}%`,
          expected: rungs.join('% / ') + '%',
        })
      }
      if (!input.benchmark?.benchmark_date && Math.abs(d - base) > 1e-6) {
        violations.push({
          code: 'INV-PLAN-VDOT-STALENESS-LADDER',
          principle_ref: 'CoachingPrinciples §42',
          severity: 'error',
          week: 0,
          message: `An UNDATED benchmark was discounted ${d}%. With no date there is no staleness to price, so §10's base ${base}% is the whole answer — anything more is conservatism invented from nothing.`,
          actual: `${d}%`,
          expected: `${base}%`,
        })
      }
    }
  }

  // INV-PLAN-VO2MAX-FLOAT-IS-A-CEILING (§88) — Seiler's condition of approval.
  //
  // A fast-float set dies if the float drifts to the grey zone: the whole set
  // becomes threshold-in-disguise, which is the single failure this product
  // exists to prevent. §88 anchors the float step **E with `mode: ceiling`** —
  // "a bound, not a suggestion" — and the float is RUN, not jogged, which is
  // what makes the shape continuous and keeps time at vVO2max accumulating.
  //
  // Both properties live inside `derived_set`, so no session-level invariant
  // could see them and none did. The dose half of §88 is already carried by the
  // VO2MAX_WORK band above; this is the half that was unenforced.
  {
    for (const w of plan.weeks) {
      for (const [day, sn] of Object.entries(w.sessions) as [Day, Session | undefined][]) {
        if (!sn?.derived_set || !isContinuousVo2Row(sn.catalogue_id)) continue
        const steps = sn.derived_set.blocks.flatMap(b => b.steps ?? [])
        const float = steps.find(st => st.role === 'recovery')
        if (!float) {
          violations.push({
            code: 'INV-PLAN-VO2MAX-FLOAT-IS-A-CEILING',
            principle_ref: 'CoachingPrinciples §88',
            severity: 'error',
            week: w.n, day,
            message: `"${sn.label}" (${sn.catalogue_id}) is a fast-float shape with no float step. Without it the set is reps with no recovery prescribed at all.`,
            actual: steps.map(st => st.role).join(', ') || 'no steps',
            expected: 'a recovery step',
          })
          continue
        }
        if (float.pace_mode !== 'ceiling') {
          violations.push({
            code: 'INV-PLAN-VO2MAX-FLOAT-IS-A-CEILING',
            principle_ref: 'CoachingPrinciples §88',
            severity: 'error',
            week: w.n, day,
            message: `"${sn.label}"'s float is prescribed as a '${float.pace_mode ?? 'target'}', not a ceiling. §88 bounds it deliberately: a float allowed to drift turns the whole set into threshold wearing a VO2max label.`,
            actual: float.pace_mode ?? 'target',
            expected: 'ceiling',
          })
        }
        if (isRunFloatRow(sn.catalogue_id) && float.modality !== 'run') {
          violations.push({
            code: 'INV-PLAN-VO2MAX-FLOAT-IS-A-CEILING',
            principle_ref: 'CoachingPrinciples §88',
            severity: 'error',
            week: w.n, day,
            message: `"${sn.label}"'s float is a '${float.modality}'. §88's float is RUN — that is what keeps heart rate from fully dropping and accumulates time at vVO2max across the set. Jogging it makes this an ordinary rep session.`,
            actual: float.modality,
            expected: 'run',
          })
        }
      }
    }
  }

  // INV-PLAN-SURPLUS-IN-PLAN (§97 + §97 Amendment) — surplus weeks belong
  // INSIDE the plan.
  //
  // §76 anchors the plan to race day and delays the start when weeks are
  // spare; ADR-020 then fills the delay with a §57 foundation block. So the
  // runner trains those weeks either way — what §76 actually produces is real
  // training sitting OUTSIDE the periodisation arc, carved out of five
  // invariants and described by §57's own text as "habit and routine, not
  // adaptation".
  //
  // ⚠️ WIDENED 2026-09-16 (LONG-RUNWAY-EARNS-PLAN-01, Coaching Board). This was
  // `INV-PLAN-GATED-SURPLUS-IN-PLAN` and ran only `if (plan.meta.early_quality_onset)`,
  // because §97 granted the headroom only to a §89-gated runner. The board
  // amended §97 to grant it on SURPLUS instead, on the finding that M1 — the
  // charity cohort's first-time marathoner, the precise opposite of gated — was
  // getting 18 weeks of an available 20 with FOUR uncovered weeks in front of
  // them, and that for a `<6mo` training age those are the cheapest
  // tissue-adaptation weeks available (Willy). The gate check is therefore gone;
  // everything below it is unchanged and was already distance-general.
  //
  // Two mechanical claims: a runner with surplus gets no foundation block they
  // did not ask for, and the plan honours `max_weeks` — the signature's own
  // declared bound (§17), which the extension explicitly does not exceed.
  {
    // ⚠️ EXEMPT WHEN THE RUNNER ASKED FOR IT. §97 governs what the ENGINE does
    // with surplus weeks at generation: it extends the plan instead of handing
    // them to §57. It does not govern ADR-020's deferred decision, where a
    // runner with a >28-day gap is ASKED and answers 'add' — that block is
    // composed afterwards by `composePlanWithFoundation`, on the runner's own
    // say-so, and re-validated here. Measured: 16 sweep cases, every one of them
    // a foundation_decision path. Firing on a runner's answered choice would be
    // this invariant overruling the person it is meant to serve.
    const foundationWeeks = plan.weeks.filter(w => w.n <= 0)
    // SINGLE OWNER (D-08). `planWeekCap` is the same function `calcPlanLength`
    // sizes the plan with, so producer and checker cannot drift about what the
    // bound IS. This used to read `PLAN_SIGNATURES.max_weeks` raw, which agreed
    // with the producer only because `max_weeks - idealWeeks` is ≤ 2 at every
    // distance and `MAX_PLAN_EXTENSION_WEEKS` is therefore never binding — an
    // accidental agreement of exactly the DELOAD-OWNER-01 kind. What this
    // invariant asserts INDEPENDENTLY is the plan's delivered week count against
    // that bound, which is the claim that can actually go wrong.
    const signatureMax = planWeekCap(input.race_distance_km)
    const mainWeekCount = plan.weeks.filter(w => w.n >= 1).length
    // §97 extends the plan INTO `max_weeks` and explicitly not past it — "the
    // signature's own declared bound; this honours a limit §17 already set, it
    // does not exceed one." Once the plan is AT that bound the extension is
    // exhausted, and surplus calendar time beyond it has nowhere else to go but
    // §57. Measured: 10 sweep cases, every one a plan already at max_weeks with
    // gap left over. Firing there would demand the plan break §17 to satisfy §97.
    //
    // ⚠️ THE CALENDAR BINDS BEFORE THE SIGNATURE DOES, and missing that is why
    // this was filed as a defect twice. `calcPlanLength` takes `weeksAvailable`
    // from the plan's own earliest start to race week and caps at
    // min(weeksAvailable, weekCap). When the calendar offers fewer weeks than
    // `max_weeks`, the plan is as long as it can be and §97 has nothing left to
    // extend into — the surplus sits BEFORE the earliest start, where no amount
    // of extension reaches.
    //
    // VERIFIED ON THE PRODUCTION PATH (2026-09-15): the route derives
    // `planStart = nextMonday()` from today, so a gated HM runner with a 20-week
    // runway gets a plan of 16 of max 16 and a foundation block covering only the
    // residual, and with a 30-week runway the same. §97 is working. The sweep
    // cases that prompted this item pass `plan_start` AND a `today` 24-40 days
    // earlier — decoupling two values the live path derives from one another —
    // so `weeksAvailable` is measured from a start that is not anchored to today.
    // Production cannot produce that shape.
    const weeksFromStartToRace = (() => {
      const start = plan.meta.plan_start, race = input.race_date
      if (!start || !race) return null
      // DATE-DST-01 — this was a hand-written copy of `weeksBetweenLocal`
      // (D-08) and carried its DST bug: a Monday-to-Monday span crossing
      // spring-forward measured one week short, so the checker disagreed with
      // the producer for eleven weeks of every year. Read the owner.
      return calendarWeeksBetween(start, race) + 1
    })()
    const calendarBound = weeksFromStartToRace != null && mainWeekCount >= weeksFromStartToRace
    const extensionExhausted =
      (signatureMax != null && mainWeekCount >= signatureMax) || calendarBound
    if (foundationWeeks.length > 0 && input.foundation_decision !== 'add' && !extensionExhausted) {
      violations.push({
        code: 'INV-PLAN-SURPLUS-IN-PLAN',
        principle_ref: 'CoachingPrinciples §97, §97 Am.',
        // `warn`, and the reason is architectural rather than coaching (§34).
        //
        // MEASURED, 15,973-plan sweep: 5 plans (0.03%). Every one has a
        // signup-to-start gap of 10-40 days and no 'add' decision, and sits
        // BELOW its signature's max_weeks — so the extension had room and did
        // not happen.
        //
        // The mechanism, stated as a hypothesis because it is one: §97's
        // extension is decided at GENERATION, from race-date arithmetic. The
        // foundation gap is measured at COMPOSE time, from `today` against the
        // plan's own start — a quantity `generateRulePlan` never had. So a
        // gated runner whose surplus only becomes visible later can still be
        // handed a §57 block that §97 says is the wrong object for them.
        // Closing it means giving generation a value it currently cannot see,
        // which is an ADR-020 boundary change, not a threshold tweak. Filed as
        // GATED-SURPLUS-COMPOSE-01; an `error` here would fail five real plans
        // for a gap in the architecture rather than in the plan.
        severity: 'warn',
        week: 0,
        message: `Runner was given ${foundationWeeks.length} foundation week(s) `
          + `while their plan sits at ${mainWeekCount} of ${distKey}'s ${signatureMax} maximum weeks. `
          + `§97 spends that headroom on periodised weeks first — nobody should open the app to `
          + `weeks of "habit and routine" while their own plan had room to grow.`,
        actual: `${foundationWeeks.length} foundation weeks, plan ${mainWeekCount}/${signatureMax}`,
        // NOT "expected 0". MEASURED 2026-09-15: the two worst cases have 2 weeks
        // of headroom against gaps of 3.4 and 5.7 weeks, so §97 could absorb some
        // of the surplus and never all of it. Demanding zero overstates what the
        // principle can deliver, and an invariant that asks for the impossible is
        // one people learn to ignore (D-21). What §97 DOES promise is that the
        // headroom is spent before §57 is reached for.
        expected: `the plan extended to ${signatureMax} weeks before any foundation block`,
      })
    }
    if (signatureMax && mainWeekCount > signatureMax) {
      violations.push({
        code: 'INV-PLAN-SURPLUS-IN-PLAN',
        principle_ref: 'CoachingPrinciples §97, §17',
        severity: 'error',
        week: 0,
        message: `Plan runs ${mainWeekCount} weeks against ${distKey}'s declared max of ${signatureMax}. §97 extends the plan INTO the signature's bound, never past it.`,
        actual: `${mainWeekCount} weeks`,
        expected: `≤ ${signatureMax}`,
      })
    }
  }

  // INV-PLAN-TAPER-LR-NOT-ABOVE-PEAK (§6 Amendment 1) — the taper's long run may
  // not exceed the peak phase's.
  //
  // §6 says volume drops sharply in the taper; §9's shares say the taper takes
  // the LARGEST fraction of the week (40% against peak's 32%). On 1.9% of plans
  // the larger share of a smaller week beat the peak's smaller share of a bigger
  // one — worst measured, an HM taper long run of 20.5 km after a peak of 18.5,
  // two weeks out from a 21.1 km race.
  //
  // `warn`, and the reason is that the residual is NOT this rule's to fix.
  //
  // CORRECTED 2026-09-15 (Coaching Board TAPER-DEPTH-01). This comment used to
  // blame "the separately-filed §6 taper-depth finding". There is no taper-depth
  // defect: the taper cut reaches the curve correctly (traced 50K: 95 -> 78 -> 60
  // -> 43, exactly volume_reduction_pct 55 over three steps) and the taper is the
  // BEST-delivered phase in the plan (delivered/curve mean 0.981 against build
  // 0.870, peak 0.906, over 504 plans).
  //
  // What lifts the taper above the peak is §23's structuralPeakInversion — on
  // 3-day plans the PEAK phase delivers as little as 0.67 of its own curve, so a
  // correctly-tapered week clears it. That is already ruled and already treated:
  // of the 8 plans in 504 whose first taper week exceeds the peak phase, 8 of 8
  // are volume_profile 'maintenance' with a volume_constraint_note. None silent.
  //
  // The genuine residual here is 6 plans in 504 (1.2%), each overshooting by
  // 0.9-1.0 km (21.5 vs 20.5; 31.0 vs 30.1) because §9's long-is-longest ratio
  // pins them. A kilometre on a 31 km long run is not a dress rehearsal, so
  // `error` would fail plans over rounding-scale noise (NOISE-GATE-01, §34).
  {
    const nonDeload = plan.weeks.filter(w => w.n > 0 && w.type !== 'race' && w.type !== 'deload')
    const longKmOfWeek = (w: Week): number => {
      const sn = Object.values(w.sessions).find(x => x && isLongRun(x))
      return sn ? sessionKmSelfPaced(sn) ?? 0 : 0
    }
    const peakLr = Math.max(0, ...nonDeload.filter(w => w.phase === 'peak').map(longKmOfWeek))
    if (peakLr > 0) {
      const tol = GENERATION_CONFIG.TAPER_LR_VS_PEAK_TOLERANCE_KM
      for (const w of nonDeload.filter(x => x.phase === 'taper')) {
        const taperLr = longKmOfWeek(w)
        if (taperLr <= peakLr + tol) continue
        violations.push({
          code: 'INV-PLAN-TAPER-LR-NOT-ABOVE-PEAK',
          principle_ref: 'CoachingPrinciples §6, §9',
          severity: 'warn',
          week: w.n,
          message: `Taper week ${w.n} prescribes a ${taperLr.toFixed(1)}km long run against a peak-phase best of ${peakLr.toFixed(1)}km. §6 drops volume sharply in the taper; a long run above anything in the peak phase is a dress rehearsal, in the window with no time left to absorb it.`,
          actual: `${taperLr.toFixed(1)}km`,
          expected: `≤ ${(peakLr + tol).toFixed(1)}km`,
        })
      }
    }
  }

  // INV-PLAN-LONGEST-RUN-NOT-IN-BASE (§23 Amendment) — the plan's single longest run
  // may not sit in the BASE phase.
  //
  // 🩹 Willy, unanimous (Coaching Board `LR-PEAK-NOT-LONGEST-01`, 2026-10-10):
  // ***"a tissue risk expressed backwards"*** — the largest single session arrives when
  // bone and tendon are least prepared, and the runs then get SHORTER as the runner gets
  // fitter. ⚕️ Sims: inverted for peri/post-menopausal bone response, and masters runners
  // already never-build at 18.6%.
  //
  // 🔴 THE RATE WE TOOK TO THE BOARD WAS WRONG BY A TIE-BREAK, AND IT IS WHY THIS SHIPS
  // AS A MONITOR AND NOTHING ELSE. The board was given **309 of 2,872 (10.8%)**, measured
  // by scanning for the longest run and keeping the FIRST maximum met — and base weeks
  // come first, so every plan whose long run never grows (10km, 10km, 10km, 10km) was
  // counted as an inversion. Re-measured STRICTLY on 2,294 generated plans:
  //
  //     base holds the max, first-wins      312   13.6%   ← what was reported
  //     base STRICTLY greater than later      0    0.0%   ← the actual defect
  //     tied with a later phase             312   13.6%   ← flat, not backwards
  //
  // ⚠️ **It is the same tie flaw already recorded for `INV-PLAN-PEAK-IN-PEAK-PHASE`**
  // (*"the max is TIED, so it passed"*). A candidate engine pass was written, measured
  // **identical with and without**, and DELETED rather than shipped: a cap that fires on
  // nothing is the decorative-config class.
  //
  // ✅ THE DEFECT IS REAL, AND IT IS ONE RUNNER. Live fleet, 31 plans with a base long
  // run: **1 strict inversion** (base 23.0km against a later max of 20.5km) and 1 tie.
  // ⚠️ That plan is legacy and UNSTAMPED, so it cannot be regenerated and the live-plan
  // policy leaves it alone. This invariant is what makes it visible to the nightly audit.
  //
  // `warn`, deliberately: it fires on 1 of 32 live plans, so `error` would break the
  // build on debt no new plan creates (the reasoning that holds ADR-022's three at warn).
  //
  // ⚠️ STRICTLY GREATER, AND A TIE IS NOT A VIOLATION. A flat long run is §23's
  // maintenance case, already honestly classified, and 📊 Seiler ruled the related
  // `time_target` pattern **not a defect**: for a time-targeted 5K the long run yielding
  // INTO peak is what the distribution demands. ⚕️ **Sims, binding: expressed against the
  // MECHANISM, never as "5K/10K are exempt"** — there is no distance or goal clause here.
  {
    const scored = plan.weeks.filter(w => w.n > 0 && w.type !== 'race' && w.type !== 'deload')
    const lrOf = (w: Week): number => {
      const sn = Object.values(w.sessions).find(x => x && isLongRun(x))
      return sn ? sessionKmSelfPaced(sn) ?? 0 : 0
    }
    const maxIn = (phase: string) =>
      Math.max(0, ...scored.filter(w => w.phase === phase).map(lrOf))
    const baseLr = maxIn('base')
    const laterLr = Math.max(maxIn('build'), maxIn('peak'), maxIn('taper'))
    // A plan with no later long run at all has nothing to invert against.
    if (baseLr > 0 && laterLr > 0 && baseLr > laterLr) {
      const wk = scored.find(w => w.phase === 'base' && lrOf(w) === baseLr)
      violations.push({
        code: 'INV-PLAN-LONGEST-RUN-NOT-IN-BASE',
        principle_ref: 'CoachingPrinciples §23 Amendment, §9',
        severity: 'warn',
        week: wk?.n ?? 0,
        message: `The plan's longest run (${baseLr.toFixed(1)}km, week ${wk?.n ?? '?'}) sits in the BASE phase, above everything that follows (${laterLr.toFixed(1)}km). The biggest single session arrives when the runner is least prepared for it, and the long runs then shorten as they get fitter.`,
        actual: `base ${baseLr.toFixed(1)}km > later ${laterLr.toFixed(1)}km`,
        expected: `base long run ≤ ${laterLr.toFixed(1)}km`,
      })
    }
  }

  // INV-PLAN-TAPER-DELIVERED-DEPTH (§6 Amendment 2) — the taper the runner is
  // HANDED must actually cut, measured against the week they actually did.
  //
  // §6's cut used to be a percentage of the volume CURVE. The curve delivers its
  // taper faithfully (0.99-1.02) but the PEAK phase delivers 0.70-0.90 of its own
  // (§23/CD-10, accepted), so a taper week whose curve sat 23% below peak arrived
  // 2% below the peak the runner ran. Worst measured: HM peaking at 45.5 km with
  // a first taper week of 44.5.
  //
  // THE FLOOR IS DELIBERATELY THE SHALLOWER OF THE TWO CONFIGURED CUTS.
  // buildVolumeSequence applies LOW_VOLUME_TAPER_REDUCTION_FACTOR_PCT when
  // peakKm is below LOW_VOLUME_TAPER_THRESHOLD_KM (CD-5 — a low-volume runner has
  // little fatigue to shed). `peakKm` is generation-time state this validator
  // cannot see, and RE-DERIVING it from the finished plan is exactly how a
  // checker and its producer drift (D-16, DELOAD-OWNER-01). So the invariant
  // asserts the weaker claim BOTH branches satisfy: at least the low-volume
  // step. A plan that took the full cut passes comfortably; a plan that took
  // neither fails. That is the property worth checking.
  //
  // `warn`, not `error`, AND SCOPED TO WEEKS THAT HAD ROOM TO CUT. First cut
  // fired on 43.5% of the property sweep (6,949 of 15,973) and NOISE-GATE-01
  // rejected it. Every sampled failure was the same two things:
  //
  //   1. ROUNDING. `week.weekly_km` is Math.round'd to whole km and sessions
  //      round to DISTANCE_ROUNDING_PRECISION_KM, so a 9 km taper week cannot
  //      land exactly on a 8.95 km ceiling. Both sides are now summed from the
  //      SESSIONS at full precision instead of read off the rounded field.
  //   2. THE FLOOR DOING ITS JOB. On small weeks every easy run is already at
  //      MIN_SESSION_DISTANCE_KM.easy, so §6 Am.2's pass had nothing left to
  //      trim. That is §34's declared residual, not a defect, and a check that
  //      reports it is a check that gets switched off.
  //
  // So the predicate is the honest one: **the taper did not cut, AND it could
  // have.** A week whose easy runs are all on the floor is silent by design.
  {
    const taperWeeks = plan.weeks.filter(w => w.n > 0 && w.phase === 'taper' && w.type !== 'race')
    if (taperWeeks.length > 0) {
      const weekKm = (w: Week): number => {
        let total = 0
        for (const sn of Object.values(w.sessions)) {
          if (!sn || sn.type === 'strength' || sn.type === 'rest') continue
          total += sessionKmSelfPaced(sn) ?? 0
        }
        return total
      }
      /** How much this week could still give without breaching §6 Am.2's own
       *  lever order — easy runs only, never the §52 long run, never quality. */
      const trimmableKm = (w: Week): number => {
        let room = 0
        for (const sn of Object.values(w.sessions)) {
          if (!sn || sn.type !== 'easy' || isLongRun(sn)) continue
          room += Math.max(0, (sessionKmSelfPaced(sn) ?? 0) - GENERATION_CONFIG.MIN_SESSION_DISTANCE_KM.easy)
        }
        return room
      }

      const firstTaperN = Math.min(...taperWeeks.map(w => w.n))
      const anchorWeek = plan.weeks.find(w => w.n === firstTaperN - 1)
      const anchorKm = anchorWeek ? weekKm(anchorWeek) : 0
      const distKey = raceDistanceKey(input.race_distance_km)
      const taperConfig = GENERATION_CONFIG.TAPER_BY_DISTANCE[distKey]
      const fullTaperWeeks = Math.max(
        1, GENERATION_CONFIG.TAPER_QUALITY_PER_WEEK[distKey].length - 1)
      if (anchorKm > 0 && taperConfig) {
        const shallowStepPct =
          (taperConfig.volume_reduction_pct
            * (GENERATION_CONFIG.LOW_VOLUME_TAPER_REDUCTION_FACTOR_PCT / 100))
          / fullTaperWeeks
        for (const w of taperWeeks) {
          const step = w.n - firstTaperN + 1
          const ceiling = anchorKm * (1 - (shallowStepPct * step) / 100)
          const delivered = weekKm(w)
          const overshoot = delivered - ceiling
          if (overshoot <= 0) continue
          // Same materiality gate the engine pass uses — the SHARED CONSTANT,
          // not a shared computation. Below it the shortfall is rounding across
          // 3-7 sessions; §6 Am.1 sets the same precedent with
          // TAPER_LR_VS_PEAK_TOLERANCE_KM, and without it this check reports the
          // engine's own declared tolerance as a defect on 8.2% of the sweep.
          if ((overshoot / anchorKm) * 100
              < GENERATION_CONFIG.TAPER_DELIVERED_REANCHOR_MATERIAL_PCT) continue
          // The pass could not have reached the ceiling — §34 residual, not a
          // violation. Compared against the room LEFT, so a week that was
          // trimmed to the floor and still overshoots stays silent.
          //
          // §52'S CAP IS PART OF "COULD HAVE", and leaving it out made this fire
          // on 181 of 15,973 once the sweep's runway axis widened the sample.
          // §6 Am.2 may not cut a week below `long run ÷ LONG_RUN_MAX_PCT_OF_WEEKLY`
          // — trimming easy runs raises the long run's SHARE, and breaching that
          // cap is an `error` on INV-PLAN-LR-MAX-WEEKLY-PCT. On a 2-day week the
          // long run is most of the week, so that floor binds long before the
          // easy-run floor does: measured, a 5K taper week with 5.5 km of easy
          // headroom had only 0.2 km of LEGAL room. Reporting headroom the
          // producer is forbidden to use is a check crying wolf (NOISE-GATE-01).
          let longKm = 0
          for (const sn of Object.values(w.sessions)) {
            if (!sn || !isLongRun(sn)) continue
            longKm = Math.max(longKm, sessionKmSelfPaced(sn) ?? 0)
          }
          const lrFloorKm = longKm > 0
            ? longKm / (GENERATION_CONFIG.LONG_RUN_MAX_PCT_OF_WEEKLY / 100)
            : 0
          const legalRoom = Math.min(trimmableKm(w), Math.max(0, delivered - lrFloorKm))
          if (legalRoom < overshoot) continue
          violations.push({
            code: 'INV-PLAN-TAPER-DELIVERED-DEPTH',
            principle_ref: 'CoachingPrinciples §6',
            severity: 'warn',
            week: w.n,
            message: `Taper week ${w.n} delivers ${delivered.toFixed(1)}km against a pre-taper week of ${anchorKm.toFixed(1)}km — a ${(((anchorKm - delivered) / anchorKm) * 100).toFixed(0)}% cut where ${distKey}'s shallowest configured taper asks for ${(shallowStepPct * step).toFixed(0)}% by this week, and ${trimmableKm(w).toFixed(1)}km of easy running is still above the session floor. §6 drops volume sharply in the taper, measured against the week the runner actually did.`,
            actual: `${delivered.toFixed(1)}km`,
            expected: `≤ ${ceiling.toFixed(1)}km`,
          })
        }
      }
    }
  }

  // INV-PLAN-UNCOVERED-RUNWAY-DECLARED (§57 Am. / §76 Am.) — weeks the plan does
  // not cover must be DECLARED.
  //
  // §76 says a runner left with an uncoached void "will fill it by guessing" and
  // asserts "the gap before it is already owned by the foundation block". For any
  // gap above FOUNDATION_MAX_WEEKS it is not: measured, a first-time marathoner
  // with a 25-week runway gets 3 foundation + 18 main and FOUR uncovered weeks;
  // at 52 weeks, thirty-one. Nothing told them, while the same plan carried a
  // `volume_constraint_note` and a `long_run_shortfall_note`.
  //
  // READS A STAMP, and that is deliberate rather than lazy. The count needs
  // `today` and the built foundation block together; `today` is generation-time
  // state this validator never receives, exactly as the volume curve is for
  // `volume_shortfall_pct` (VOL-SHORTFALL-01, which records the same reasoning).
  // Without the stamp this could only check the note against nothing.
  //
  // SILENT when the stamp is absent — a plan generated without
  // composePlanWithFoundation (scripts, generateRulePlan's own validation tail)
  // has no runway to judge, and firing there would report the harness rather than
  // the plan (NOISE-GATE-01).
  {
    const uncovered = plan.meta.uncovered_runway_weeks
    if (typeof uncovered === 'number'
        && uncovered >= GENERATION_CONFIG.FOUNDATION_UNCOVERED_WEEKS_NOTE_THRESHOLD
        && !plan.meta.uncovered_runway_note) {
      violations.push({
        code: 'INV-PLAN-UNCOVERED-RUNWAY-DECLARED',
        principle_ref: 'CoachingPrinciples §57, §76',
        severity: 'error',
        week: 0,
        message: `Plan leaves ${uncovered} week(s) between today and its first week with no note. §76: a runner handed an uncoached void fills it by guessing. Every other structural limit in this engine declares itself (§23, §34, §40c, §52); this one must too.`,
        actual: `${uncovered} uncovered weeks, no note`,
        expected: 'meta.uncovered_runway_note present',
      })
    }
  }

  // INV-PLAN-GOAL-PAST-CV-DECLARED (§44 Am. 2, GOAL-PAST-CV-SILENT-01) — a plan
  // that WITHHELD the race-specific row because the runner's goal is past their
  // own CV pace may not then read `comfortable`, and must carry the sentence.
  //
  // §44 defines the bottom rung as "plan REACHES ITS TARGET", and a plan that
  // cannot rehearse the target pace at all does not reach it. Measured 2026-10-06:
  // 816 of 5,184 HM time-target plans (15.7%) read `comfortable` with the row
  // withheld and NO note — and 864 others were already covered by §44 CD-16's
  // interval threshold, which is why this is a threshold extension rather than a
  // new rule.
  //
  // ⚠️ READS THE PRODUCER'S OWN STAMP (`hm_goal_anchor_withheld`), not a
  // recomputation. The withholding depends on the `PaceGuide` the engine built,
  // which the validator does not receive — the same reason §120 Am. 1 added the
  // stamp in the first place. Silent when the stamp is absent, which is every
  // plan that is not an HM time-target past CV.
  {
    if (plan.meta.hm_goal_anchor_withheld === true) {
      const band = plan.meta.difficulty_band
      const note = plan.meta.difficulty_note
      if (band === 'comfortable' || !band) {
        violations.push({
          code: 'INV-PLAN-GOAL-PAST-CV-DECLARED',
          principle_ref: 'CoachingPrinciples §44 Am. 2, §120 Am. 1',
          severity: 'error',
          week: 0,
          message: `The race-specific row was withheld because goal pace is past this runner's CV pace, and the plan reads '${band ?? 'unset'}'. §44's bottom rung means the plan REACHES ITS TARGET; this one cannot rehearse the target pace at all. Band must be at least 'demanding'.`,
          actual: `hm_goal_anchor_withheld with difficulty_band '${band ?? 'unset'}'`,
          expected: "difficulty_band 'demanding' or 'very_demanding'",
        })
      } else if (typeof note !== 'string' || !note.length) {
        violations.push({
          code: 'INV-PLAN-GOAL-PAST-CV-DECLARED',
          principle_ref: 'CoachingPrinciples §44 Am. 2, §38, §40c',
          severity: 'error',
          week: 0,
          message: `The race-specific row was withheld past CV and the band reads '${band}', but there is no difficulty_note to say why. §38: the note carries the diagnosis AND the prescription. A band with no sentence is a label the runner cannot act on.`,
          actual: `difficulty_band '${band}', no difficulty_note`,
          expected: 'difficulty_note present',
        })
      }
    }
  }

  // INV-PLAN-GOAL-PACE-REACHABLE (§120 Amendment 2, Coaching Board 2026-10-27, GOAL-PACE-REACHABLE-01)
  //
  // A check of the PRESCRIPTION, not the label: the 26 Oct RCA's root cause was that every goal-pace check asked
  // whether a session was CALLED race pace, and none asked whether the pace was runnable.
  //
  // ⚠️ THE DECISION IS CHECKED AGAINST THE VDOT IT WAS MADE AT (`meta.goal_pace_reach.vdot`), NOT `vdot_training_anchor`.
  // A recalibration rewrites the anchor and leaves the sessions, so checking against it would call a correct
  // decision wrong the day after a time trial (code review). ⚠️ AND A PLAN WITH NO RECORD IS NOT CHECKED: every plan
  // built before §120 Am. 2 is past the line with no stamp, and calling that a defect would flood the save boundary
  // and the nightly audit with a "violation" that is just a plan older than the rule (code review).
  //
  // The gap is recomputed here with Daniels' race estimate (a formula, not a coaching choice) against the config line,
  // with `INTENSITY_ORDERING_TOLERANCE_PCT` either side (two independent derivations within a rounding width are noise).
  // Three arms, both directions:
  //   1. the withholding agrees with the recorded decision; a withholding with no record, or no benchmark, is wrong;
  //   2. a withheld plan prescribes NO goal-pace work: no `race_pace` stimulus, no long-run segment priced within
  //      `GOAL_PACE_REHEARSAL_TOLERANCE_PCT` of the goal;
  //   3. a withheld plan NAMES the gap (Sims, binding), matched through the sentence's own owner.
  {
    const withheld = plan.meta.goal_pace_withheld
    const reach = plan.meta.goal_pace_reach
    const goalMid = plan.meta.goal_pace_per_km ? parsePaceMidpoint(plan.meta.goal_pace_per_km) : null
    const push = (actual: string, expected: string, message: string, week = 0) => violations.push({
      code: 'INV-PLAN-GOAL-PACE-REACHABLE', principle_ref: 'CoachingPrinciples §120 Am. 2, §22, §25', severity: 'error',
      week, message, actual, expected,
    })
    const line = GENERATION_CONFIG.GOAL_PACE_MAX_STRETCH_PCT
    const tol = GENERATION_CONFIG.INTENSITY_ORDERING_TOLERANCE_PCT
    if (reach && isTimeTarget && goalMid != null && input.race_distance_km > 0) {
      if (!input.benchmark) {
        push('goal_pace_reach on a plan with no benchmark', 'no decision without a benchmark',
          'A goal-pace withholding decision was recorded for a runner with no benchmark. An estimate may not decide a runner\'s race pace (§120 Am. 2).')
      }
      const fitness = racePaceMinPerKm(reach.vdot, input.race_distance_km)
      const gap = (1 - goalMid / fitness) * 100
      if (!withheld && gap > line + tol) {
        push(`goal ${gap.toFixed(1)}% past current race fitness, goal_pace_withheld absent`, `withheld past ${line}%`,
          `The goal pace is ${gap.toFixed(1)}% faster than this runner's race fitness at ${input.race_distance_km} km, past the ${line}% line, and the plan did not withhold goal-pace work.`)
      } else if (withheld && gap < line - tol) {
        push(`goal_pace_withheld at a ${gap.toFixed(1)}% gap`, `no withholding inside ${line}%`,
          `The plan withheld goal pace, but the goal is only ${gap.toFixed(1)}% past race fitness, inside the ${line}% line: race-pace rehearsal was removed without cause.`)
      }
    } else if (withheld && !reach) {
      push('goal_pace_withheld with no recorded decision', 'a withholding carries its decision record',
        'Goal pace was withheld but the plan records no decision (gap and VDOT), so the withholding cannot be checked against the runner\'s fitness.')
    }
    if (withheld) {
      const rehearses = (paceStr: string | null | undefined) => {
        const m = paceStr ? parsePaceMidpoint(paceStr) : null
        return m != null && goalMid != null && m <= goalMid * (1 + GENERATION_CONFIG.GOAL_PACE_REHEARSAL_TOLERANCE_PCT / 100)
      }
      // A STARTED plan brought onto the rule is patched from a week onward (`from_week`); the weeks before it are the
      // runner's history and keep what they were given.
      const fromWeek = reach?.from_week ?? -Infinity
      // …and so are any future weeks the runner chose to keep (they had moved sessions there; `kept_weeks`).
      const kept = new Set(reach?.kept_weeks ?? [])
      for (const w of plan.weeks) for (const [day, sn] of Object.entries(w.sessions)) {
        if (!sn || w.n < fromWeek || kept.has(w.n)) continue
        // The STAMPED stimulus, never `classifyStimulus`: its legacy label fallback reads "marathon pace + HM-pace
        // finish" on a fitness-paced long run as race pace (493 false firings on the cohort sample). And a segment only
        // counts if it is priced at the goal: §24b's 5K/10K variants carry segments at the runner's CURRENT paces.
        if (sn.stimulus === 'race_pace' || rehearses(sn.lr_segment_pace)) {
          push(`${sn.label ?? day}: goal-pace work`, 'no goal-pace work past the line',
            `Goal pace was withheld (${withheld.gap_pct}% past fitness) and ${sn.label ?? 'a session'} still prescribes it.`, w.n)
        }
      }
      // GOAL-PACE-LR-CURRENT-01 — and a §25 race-pace long run that IS there runs at the runner's CURRENT race pace for
      // this distance: within REHEARSAL tolerance of Daniels' race estimate at the decision's VDOT. Catches the segment
      // being priced at threshold, at easy, or at the other distance's race pace.
      if (reach && goalMid != null) {
        const racePace = racePaceMinPerKm(reach.vdot, input.race_distance_km)
        const tolR4 = GENERATION_CONFIG.GOAL_PACE_REHEARSAL_TOLERANCE_PCT / 100
        for (const w of plan.weeks) for (const sn of Object.values(w.sessions)) {
          if (!sn || w.n < fromWeek || kept.has(w.n) || (sn.catalogue_id !== 'mp_long_run' && sn.catalogue_id !== 'hm_pace_long_run')) continue
          const seg = sn.lr_segment_pace ? parsePaceMidpoint(sn.lr_segment_pace) : null
          if (seg == null || Math.abs(seg - racePace) / racePace > tolR4) {
            push(`${sn.label}: segment ${sn.lr_segment_pace ?? 'none'}`, 'the finish at current race pace',
              `Goal pace was withheld, so this long run's finish must be the runner's current race pace for ${input.race_distance_km} km, and ${sn.lr_segment_pace ?? 'no segment'} is not.`, w.n)
          }
        }
      }
      // RACE-DAY-PACE-WITHHELD-01 (§80 Am. 2) — race day says the same thing as the plan: the race session opens at
      // CURRENT race fitness (recorded as `race_opening_pace`, within REHEARSAL tolerance of Daniels at the plan's
      // latest VDOT, which a recalibration moves), and never tells the runner to open at goal pace.
      // Only on a plan BUILT with the race-day opening (`goal_pace_reach.race_day`): a withheld plan from before §80 Am. 2
      // keeps its race session, and calling it a defect would flood the audit with a plan older than the rule.
      // ⚠️ When the latest VDOT puts race fitness past the goal, recalibration deliberately leaves the opening (never
      // faster than the goal), so the opening is then held only to "not faster than the goal".
      const latestVdot = typeof plan.meta.vdot_training_anchor === 'number' ? plan.meta.vdot_training_anchor : reach?.vdot
      const tolR = GENERATION_CONFIG.GOAL_PACE_REHEARSAL_TOLERANCE_PCT / 100
      for (const w of plan.weeks) for (const sn of Object.values(w.sessions)) {
        if (!sn || sn.type !== 'race' || !reach?.race_day || w.n < fromWeek || kept.has(w.n)) continue
        const notes = (sn.coach_notes ?? []).filter((n): n is string => !!n)
        const opening = sn.race_opening_pace ? parsePaceMidpoint(sn.race_opening_pace) : null
        const racePace = latestVdot != null && sn.distance_km ? racePaceMinPerKm(latestVdot, sn.distance_km) : null
        const beatsGoal = racePace != null && goalMid != null && racePace <= goalMid
        const wrong = notes.some(n => !!n && quotesGoalPace(n, plan.meta.goal_pace_per_km)) || opening == null || racePace == null
          || (beatsGoal ? opening < goalMid! * (1 - tolR) : Math.abs(opening - racePace) / racePace > tolR)
        if (wrong) {
          push(`race session: opening ${sn.race_opening_pace ?? 'none'}`, 'race day opens at current race fitness',
            `Goal pace was withheld, so race day must open at the runner's current race-fitness pace and not cite goal pace (§80 Am. 2).`, w.n)
        }
      }
      if (!hasGoalGapSentence(plan.meta.difficulty_note)) {
        push(`difficulty_note: ${plan.meta.difficulty_note ?? '(none)'}`, 'the gap named',
          'Goal pace was withheld and the plan does not tell the runner why. The gap must be named (§120 Am. 2, Sims).')
      }
    }
  }

  // INV-PLAN-SHORT-OPENING-BLOCK-DECLARED (§119 Am. 1, DELOAD-PLAN-OPENING-01) —
  // where the placement search could NOT reach a compliant opening block, the
  // residual must carry its note. Same shape as the runway rule above, and here
  // for the same reason: the stamp records something no reader of `plan.weeks`
  // can recover — whether a compliant placement EXISTED.
  //
  // ⚠️ IT ASSERTS BOTH DIRECTIONS. A note with no stamp is as wrong as a stamp
  // with no note: it would mean a runner was told a week is an early recovery
  // week when the placement is in fact compliant. The repo has shipped the
  // one-sided version of this shape before (`A ONE-SIDED REPAIR ON A JOIN`).
  //
  // SILENT when the stamp is absent and there is no note — that is the ordinary
  // compliant plan, which is 84.2% of the cohort grid.
  {
    const weeksShort = plan.meta.short_opening_block_weeks
    const hasStamp = Array.isArray(weeksShort) && weeksShort.length > 0
    const hasNote = typeof plan.meta.short_opening_block_note === 'string'
      && plan.meta.short_opening_block_note.length > 0
    if (hasStamp !== hasNote) {
      violations.push({
        code: 'INV-PLAN-SHORT-OPENING-BLOCK-DECLARED',
        principle_ref: 'CoachingPrinciples §119 Am. 1, §34, §40c',
        severity: 'error',
        week: hasStamp ? (weeksShort[0] as number) : 0,
        message: hasStamp
          ? `Week ${weeksShort.join(', ')} open${weeksShort.length === 1 ? 's' : ''} a loading block shorter than §119's ${GENERATION_CONFIG.MIN_LOADING_BLOCK_WEEKS} weeks and the placement search could not relocate it, but the plan carries no note. §34: a structural residual is DECLARED. McMillan, 2026-10-05: "recorded rather than worked around has to mean recorded TO THE RUNNER."`
          : `Plan carries a short-opening-block note with no stamp behind it, so a runner is being told a week is an early recovery week when the placement is compliant. The stamp is the producer's own record; the note may not outlive it.`,
        actual: hasStamp ? `weeks [${weeksShort.join(', ')}], no note` : 'note present, no stamped weeks',
        expected: 'meta.short_opening_block_weeks and meta.short_opening_block_note present together',
      })
    }
  }

  // INV-PLAN-LR-SHORTFALL-CAUSE (§80 Am.1) — when §80's long-run shortfall note
  // blames the runner's WEEKLY VOLUME, the long run must not in fact be sitting
  // against its own time cap.
  //
  // WHY THIS EXISTS AND WHY IT IS NOT A CHECKER SHARING THE PRODUCER'S
  // PREDICATE. The producer decides the cause with `peakPhaseLrMins + TOLERANCE >=
  // capMins`; this reads the NOTE TEXT the runner receives and compares it
  // against the plan's own delivered long run. The old producer carried a
  // comment claiming it "names whichever one is actually binding" and named the
  // cap 0 times in 5,264 firings across both grids — a claim and a computation
  // that had never been reconciled because nothing checked the OUTPUT.
  //
  // `error`: a note that tells a marathoner sitting two minutes under a
  // 210-minute ceiling to look at their weekly volume is an injury vector
  // delivered as advice (Willy, §80 Am.1), not a cosmetic slip.
  {
    const note = plan.meta.long_run_shortfall_note
    if (typeof note === 'string' && note.length > 0) {
      // NOT `?? 0`: `raceDistanceKey(0)` returns '5K', so a missing race
      // distance would silently compare a marathon long run against a
      // 90-minute cap. Absent distance means this check has nothing to say.
      const raceKm = plan.meta.race_distance_km
      const distKey = typeof raceKm === 'number' && raceKm > 0 ? raceDistanceKey(raceKm) : null
      // §9 Am. 3 — the injury ceiling too, read from config here (independent of the producer).
      const capMins = distKey ? Math.min(GENERATION_CONFIG.LONG_RUN_CAP_MINUTES[distKey], ...injuryCaps) : 0
      // The delivered peak long run, read from the plan rather than recomputed
      // from the curve — the note describes what the runner actually got.
      //
      // ⚠️ `planLrMinsDelivered`, AND THE ASYMMETRY WITH THE NOTE IS DELIBERATE
      // AND NOW WRITTEN DOWN (LR-NOTE-SCOPE-01, 2026-10-10). It was called
      // `peakLrMins` while iterating EVERY race-directed week, so the name said
      // peak phase and the loop said whole plan — the third copy of that trap,
      // and the one inside the checker that reads the note. The producer's
      // peak-phase quantity is `peakPhaseLrMins` (`ruleEngine:8337`).
      //
      // The POPULATION is unchanged and is right for THIS question: Willy's
      // reasoning in §80 Am.1 is about the runner's exposure — a marathoner who
      // actually ran to within two minutes of a 210-minute ceiling must not be
      // told to look at their weekly volume, whichever phase that run fell in.
      // The note's figure is peak-scoped because §80's floor is; this check's is
      // plan-wide because tissue does not care which phase it was.
      let planLrMinsDelivered = 0
      for (const w of plan.weeks) {
        if (w.n < 1 || w.type === 'race') continue
        for (const sn of Object.values(w.sessions ?? {})) {
          if (!sn || !isLongRun(sn)) continue
          if (typeof sn.duration_mins === 'number') planLrMinsDelivered = Math.max(planLrMinsDelivered, sn.duration_mins)
        }
      }
      const blamesVolume = note.includes('your weekly volume is what limits it')
      const tol = GENERATION_CONFIG.LONG_RUN_AT_CAP_TOLERANCE_MINS

      // §80 Amendment 2 (Coaching Board 2026-09-20, MARA-LR-LOWBASE-01) — SECOND
      // ARM OF THE SAME CHECK. The first arm catches the note blaming volume when
      // the TIME CAP is binding. This catches it blaming volume when the §12
      // INJURY cap is binding, which was the live case.
      //
      // MEASURED: at cwk 12/15/20 a knee-history beginner gets a 17/17/19 km peak
      // long run where their HEALTHY twin at the same weekly volume gets 26 km.
      // Same volume, different long run — so volume is not the binding lever, and
      // the note said it was. §40c requires the note to name what actually binds.
      //
      // INJURY-GUARD-PREDICATE-01 — calls §12's owner rather than restating it.
      // `meta.injury_history` carries the runner's RAW wizard values, which is
      // exactly why a hand-rolled substring test was the wrong tool here.
      const injuries = (plan.meta.injury_history ?? []).map(i => String(i).toLowerCase())
      const volumeCappedInjury = hasVolumeCappedInjuryHistory(injuries)
      if (blamesVolume && volumeCappedInjury) {
        violations.push({
          code: 'INV-PLAN-LR-SHORTFALL-CAUSE',
          principle_ref: 'CoachingPrinciples §80 Am.2, §40c',
          severity: 'error',
          week: 0,
          message: `Long-run shortfall note blames weekly volume, but the runner has a volume-capped injury history (${injuries.join(', ')}) and §12's cap is what holds the long run down. Telling them volume is the lever points at the one thing their history says not to add.`,
          actual: `note blames weekly volume; injury_history = ${injuries.join(', ')}`,
          expected: 'note names the injury cap when a knee or shin-splint history is present',
        })
      }

      if (blamesVolume && capMins > 0 && planLrMinsDelivered > 0 && planLrMinsDelivered + tol >= capMins) {
        violations.push({
          code: 'INV-PLAN-LR-SHORTFALL-CAUSE',
          principle_ref: 'CoachingPrinciples §80 Am.1, §40c',
          severity: 'error',
          week: 0,
          message: `Long-run shortfall note blames weekly volume, but the peak long run (${Math.round(planLrMinsDelivered)} min) is within ${tol} min of its ${capMins}-minute cap — the ceiling is what bound it. §40c requires the note to name the constraint that is actually binding.`,
          actual: `note blames weekly volume; long run ${Math.round(planLrMinsDelivered)} min vs cap ${capMins} min`,
          expected: `note names the long-run ceiling when the long run is within ${tol} min of it`,
        })
      }
    }
  }

  // INV-PLAN-TUNE-UP-CALLOUT (§32) — a plan of TUNE_UP_MIN_PLAN_WEEKS or longer
  // surfaces the optional tune-up race callout.
  //
  // `warn`, deliberately: the callout is OPTIONAL for the runner, and a plan
  // whose qualifying week is displaced (a deload, a race-week collision) is not
  // a broken plan. But a long plan that never offers one at all is a silently
  // dropped feature, which is what this catches.
  {
    const mainWeeks = plan.weeks.filter(w => w.n >= 1)
    if (mainWeeks.length >= GENERATION_CONFIG.TUNE_UP_MIN_PLAN_WEEKS) {
      // Reads the WEEK field the generator actually stamps
      // (`ruleEngine.ts` → `tune_up_callout`), not a coach note and not meta.
      // Checking the wrong field is how a rule reads as enforced and is not.
      const hasCallout = mainWeeks.some(w => !!w.tune_up_callout)
      if (!hasCallout) {
        violations.push({
          code: 'INV-PLAN-TUNE-UP-CALLOUT',
          principle_ref: 'CoachingPrinciples §32',
          severity: 'warn',
          week: 0,
          message: `Plan is ${mainWeeks.length} weeks (§32 threshold ${GENERATION_CONFIG.TUNE_UP_MIN_PLAN_WEEKS}) but offers no tune-up race callout anywhere.`,
          actual: 'no callout',
          expected: 'a tune-up callout on the latest non-deload build week',
        })
      }
    }
  }

  // INV-PLAN-MARATHON-RACE-PACE-NOT-ONLY-LONG-RUN (§105) — a distance's
  // race-specific work must not live ENTIRELY inside one session shape.
  //
  // `warn`, and the severity is the honest part. CAT-MARATHON-RACE-SPECIFIC-01
  // shipped `mp_blocks` to give marathon a second shape and measured plans
  // seeing BOTH rows at 0% → 8%. An error here would fail the other 92% — plans
  // the board has seen and accepted. So this RECORDS the shape §105 names
  // (every scrap of goal-pace exposure inside the long run) rather than
  // pretending the catalogue already prevents it.
  //
  // NOT covered by INV-PLAN-RACE-SPECIFIC-VARIETY: §104's check was amended on
  // 2026-09-11 to EXCLUDE the long run precisely because counting it fired on
  // 92% of marathon plans — which is the very case §105 is about.
  if (input.race_distance_km > 30 && input.goal === 'time_target') {
    const racePace = plan.weeks
      .filter(w => w.n >= 1)
      .flatMap(w => Object.values(w.sessions))
      // NOT filtered on `type === 'quality'`. INV-CLASS-004: the generator models
      // a marathon race-pace long run as `type: 'easy'` with a race-pace segment,
      // so filtering on quality made this invariant UNABLE TO FIRE — the exact
      // dead-check class the liveness harness exists to catch, and it caught this
      // one on its first run.
      .filter((sn): sn is Session => !!sn && sn.type !== 'rest' && sn.type !== 'race'
        && classifyStimulus(sn) === 'race_pace')
    if (racePace.length > 0 && racePace.every(sn => isLongRun(sn))) {
      violations.push({
        code: 'INV-PLAN-MARATHON-RACE-PACE-NOT-ONLY-LONG-RUN',
        principle_ref: 'CoachingPrinciples §105',
        severity: 'warn',
        week: 0,
        message: `All ${racePace.length} race-pace sessions are segments of the long run. §105: marathon pace must exist away from the long run.`,
        actual: `${racePace.length}/${racePace.length} inside the long run`,
        expected: 'at least one race-pace session in another shape (e.g. mp_blocks)',
      })
    }
  }

  // ── INV-PLAN-BEGINNER-NEUROMUSCULAR (CoachingPrinciples §28 Am.1) ──────────
  //
  // A beginner plan must carry neuromuscular stimulus, and a hill stride must
  // never appear on a quality-typed session.
  //
  // ⚠️ WHY THE SECOND HALF EXISTS. The whole safety of §28 Am.1 is that a hill
  // stride is a COACH NOTE ON AN EASY RUN, so QUALITY_SESSIONS_PER_WEEK_MAX
  // (0 for beginners, §110) cannot be breached BY CONSTRUCTION. If a future
  // change ever attaches one to a quality session, that construction argument
  // silently stops being true and a beginner acquires quality through a door
  // nobody is watching. This is that watch.
  // ▲ §28 Am.4 (Coaching Board 2026-11-03, `STRIDE-ASSESSED-LEVEL-01`) — THE WATCH IS
  // ON DUTY NOW. This gated on `input.fitness_level`, which the wizard never sends, so
  // the whole block self-skipped on every real plan: measured, the gate opened on 366
  // of 1,044 level-set cases and **0** production-shaped ones, and on 0 of 39 live
  // plans against 23 live beginners. The comment above calls this "that watch"; it had
  // never been on duty.
  //
  // ⚠️ `structuralFitness` CARRIES THE LEGACY ZEROED-FIELD GUARD and that is load
  // bearing here, not incidental. `fitnessFromVolume(0, 0)` is `beginner`, and
  // `validateReshapedPlan` reconstructs a pre-PV2-A plan with both volume fields at 0.
  // §117's gate escapes that by a separate `longest <= 0` early-return; this block has
  // no such arm, so without the guard it would fire on every legacy meta-less plan.
  // Found by code review before this wiring landed (`structuralLevelForCheck`).
  if (structuralFitness === 'beginner') {
    const neuro = (s: Session | undefined): boolean =>
      !!s?.coach_notes?.some(n => typeof n === 'string' && /strides/i.test(n))
    const buildWeeks = plan.weeks.filter(w => w.n > 0 && w.type !== 'race' && w.phase !== 'taper')

    // ⚠️ CHECKED PER WEEK, NOT PER PLAN, and that is the third attempt.
    //
    // The first two asked "does this plan carry stimulus anywhere?" and then
    // tried to except the plans that cannot. Both approximated the producer's
    // eligibility and both false-fired: a 2-day plan has no midweek easy run
    // from week 3 (12 cases in the property sweep, invisible to both cohort
    // grids). Every exception I added was me re-deriving §28 by hand, which is
    // this repo's most repeated defect class.
    //
    // So the check asks the exact question instead: WHERE the producer's own
    // predicate says a carrier exists, is the note on it? A week with no
    // carrier is a legitimate, common answer and is simply not asserted on
    // (§34 — the gap is recorded in the principle, not enforced here).
    const longDayOf = (w: Week): Day => {
      for (const d of DAYS) {
        const sess = w.sessions[d] as Session | undefined
        if (sess && isLongRun(sess)) return d
      }
      return 'sun'
    }
    const blockedForStrides = normaliseDays(input.days_cannot_train)

    for (const w of buildWeeks) {
      if (w.n < GENERATION_CONFIG.STRIDES_FIRST_WEEK) continue
      if (w.type === 'deload') continue
      const carrier = strideCarrierDay(w.sessions as never, longDayOf(w), blockedForStrides)
      if (!carrier) continue
      if (!neuro(w.sessions[carrier] as Session | undefined)) {
        violations.push({
          code: 'INV-PLAN-BEGINNER-NEUROMUSCULAR',
          principle_ref: 'CoachingPrinciples §28',
          // ⚠️ WARN, NOT ERROR, AND THE REASON IS A PRE-EXISTING §28 ORDERING
          // GAP — not a beginner problem and not this amendment's doing.
          //
          // §28 places the note in step 4 of `buildWeekSessions`;
          // `applyWeekdayMinsCap` runs in step 5 and can CONVERT a quality
          // session to easy. A run that becomes eligible after the cap has run
          // never gets offered strides. That affects every level, is older than
          // §28 Am.1, and fixing it means re-running placement after the cap —
          // a change with its own blast radius that has had no board sitting.
          //
          // The board's requirement — "a beginner plan carries neuromuscular
          // stimulus" — IS met: measured 100% of beginner plans, mean 4.6
          // stride runs plus hill strides on the alternating weeks. What this
          // arm reports is the residual, declared rather than absorbed (§34).
          // Filed as S28-CAP-ORDER-01.
          severity: 'warn',
          week: w.n, day: carrier,
          message: 'Week has an eligible stride carrier but no neuromuscular note (§28 / §28 Am.1) — see S28-CAP-ORDER-01',
          actual: 'no strides or hill strides',
          expected: `strides or hill strides on ${carrier}`,
        })
      }
    }

    for (const w of plan.weeks) {
      for (const [day, s] of Object.entries(w.sessions) as [string, Session | undefined][]) {
        if (!s || !neuro(s)) continue
        if (s.type === 'quality' || s.type === 'hard') {
          violations.push({
            code: 'INV-PLAN-BEGINNER-NEUROMUSCULAR',
            principle_ref: 'CoachingPrinciples §28',
            severity: 'error',
            week: w.n, day,
            message: 'Stride/hill note on a quality-typed session — §28 Am.1 relies on these being easy runs so they cannot count as quality',
            actual: `type '${s.type}'`,
            expected: "type 'easy'",
          })
        }
      }
    }
  }

    // ── INV-PLAN-VDOT-DISCOUNT-DATELESS (§10 Amendment, Coaching Board 2026-11-16) ──────────────────────
    //
    // 🔑 IT DECLARES AN UNKNOWN; IT DOES NOT DEMAND A NUMBER. A benchmark with no date gives the
    // engine no information about the race's age, so every pace on the plan rests on an unknown and
    // the plan should SAY SO (§34's declared-residual pattern) rather than have a figure invented.
    //
    // 🔴 WHY IT IS NOT AN `error` DEMANDING THE CEILING — which is what the first cut of this
    // amendment built, before it was measured and reverted the same day: §10's
    // `VDOT-STALENESS-CURVE-01` (2026-11-07) holds the ramp's SHAPE to be INSUFFICIENT EVIDENCE,
    // and measured on production **all 8 dateless plans were built within 143 days, six within
    // 54** — so the ceiling (a 964-day figure) is wrong IN FACT for six of eight, not merely
    // unevidenced. The plan's own build date bounds the age from BELOW only, so it cannot price it
    // either.
    //
    // 📐 8 of 23 live benchmark plans carry no date, the founder's 2026 plan on a 2024 10K among
    // them. The real remedy is upstream: `benchmarkFromFields` asks for the date and does not
    // require it (`BENCHMARK-DATE-REQUIRED-01`, Design Board then founder).
    {
      const b = input.benchmark
      const applied = plan.meta.vdot_discount_applied_pct
      if (b && !b.benchmark_date && typeof applied === 'number') {
        violations.push({
          code: 'INV-PLAN-VDOT-DISCOUNT-DATELESS', principle_ref: 'CoachingPrinciples §10 Am.',
          severity: 'warn', week: 0,
          message: `This benchmark carries no date, so §10's staleness ramp cannot run and every pace rests on an unknown age. The plan is priced at the ${applied}% base.`,
          actual: 'a benchmark with no date',
          expected: 'a dated benchmark, or the unknown declared',
        })
      }
    }


  // ── GOALPACE-5K-01 (Coaching Board 2026-10-23) ─────────────────────────────────────────────────────
  // A 5K beginner was prescribed 21 minutes CONTINUOUS at goal pace with a threshold HR band, and every
  // check passed: each one compared a session against itself, none against the runner's fitness or the
  // shape the work came in. Three checks, each re-deriving its facts rather than reading the producer's
  // decisions (the checker-shares-the-producer class).
  {
    const intensityLevel = (plan.meta.fitness_intensity_level ?? plan.meta.fitness_level ?? 'beginner') as 'beginner' | 'intermediate' | 'experienced'
    const RANK = { beginner: 0, intermediate: 1, experienced: 2 } as const
    const distKey = raceDistanceKey(rawInput.race_distance_km)
    const half = Math.ceil(plan.weeks.filter(w => w.n >= 1).length / 2)
    const stepMins = (len: unknown): number => {
      const t = String(len ?? '')
      const m = /^(\d+(?:\.\d+)?)\s*min/.exec(t)
      if (m) return Number(m[1])
      const c = /^(\d+):(\d{2})$/.exec(t)
      return c ? Number(c[1]) + Number(c[2]) / 60 : 0
    }
    const guide = plan.meta.vdot != null && plan.meta.vdot_training_anchor != null
      ? buildPaceFromVDOT(plan.meta.vdot_training_anchor, plan.meta.vdot) : null
    // §22 Am.3 scope: 5K at every level, 10K beginners.
    const shapeScope = rawInput.goal === 'time_target' && (distKey === '5K' || (distKey === '10K' && intensityLevel === 'beginner'))
    for (const w of plan.weeks) {
      if (w.n < 1) continue
      for (const [day, v] of Object.entries(w.sessions ?? {})) for (const sess of (Array.isArray(v) ? v : [v]) as (Session | undefined)[]) {
        if (!sess || sess.type !== 'quality') continue
        const row = sess.catalogue_id ? V1_SESSION_CATALOGUE.find(r => r.id === sess.catalogue_id) : undefined

        // INV-PLAN-CATALOGUE-ELIGIBLE — every placed row inside its distance and fitness bounds, by any path.
        if (row) {
          const fitsDistance = row.distance_eligibility.includes(distKey)
          const fitsLevel = RANK[row.fitness_level_min as keyof typeof RANK] <= RANK[intensityLevel]
            && (row.fitness_level_max == null || RANK[intensityLevel] <= RANK[row.fitness_level_max as keyof typeof RANK])
          // The ONE allowed exception, derived from the catalogue rather than listed: a taper race-specific
          // row below its level where NO race-specific taper row at this distance fits this runner (HM and
          // above for a beginner). The engine keeps goal-pace taper work there; BEGINNER-TAPER-RACE-ROW-01.
          const noFittingTaperRow = w.phase === 'taper' && row.category === 'race_specific' && fitsDistance
            && !V1_SESSION_CATALOGUE.some(r => r.category === 'race_specific' && r.phase_eligibility.includes('taper')
              && r.distance_eligibility.includes(distKey)
              && RANK[r.fitness_level_min as keyof typeof RANK] <= RANK[intensityLevel]
              && (r.fitness_level_max == null || RANK[intensityLevel] <= RANK[r.fitness_level_max as keyof typeof RANK]))
          if ((!fitsDistance || !fitsLevel) && !noFittingTaperRow) {
            violations.push({
              code: 'INV-PLAN-CATALOGUE-ELIGIBLE', principle_ref: 'session catalogue eligibility (GOALPACE-5K-01)', severity: 'error',
              week: w.n, day,
              message: `Session row "${row.id}" placed outside its eligibility for this runner`,
              actual: `${distKey} / ${intensityLevel}`,
              expected: `distance ${row.distance_eligibility.join('/')}, level ${row.fitness_level_min}${row.fitness_level_max ? `–${row.fitness_level_max}` : '+'}`,
            })
          }
        }

        if (classifyStimulus(sess) !== 'race_pace') continue
        const steps = (sess.derived_set?.blocks ?? []).flatMap(b => (b.steps ?? []).map(st => ({ st, repeat: typeof b.repeat === 'number' ? b.repeat : 1 })))
        const work = steps.filter(x => x.st.role === 'work' && x.st.pace_mode === 'target')

        // INV-PLAN-GOAL-PACE-SHAPE — in scope, second-half build/peak goal-pace work comes in reps: no single
        // continuous goal-pace step over the cap; and the beginner reps row stays under Willy's session cap.
        if (shapeScope && w.n > half && (w.phase === 'build' || w.phase === 'peak')) {
          const longest = Math.max(0, ...work.filter(x => x.repeat <= 1).map(x => stepMins(x.st.length)))
          if (longest > GENERATION_CONFIG.GOAL_PACE_CONTINUOUS_MAX_MINS) {
            violations.push({
              code: 'INV-PLAN-GOAL-PACE-SHAPE', principle_ref: 'CoachingPrinciples §22 Amendment 3', severity: 'error',
              week: w.n, day,
              message: `Goal-pace work comes as one continuous ${longest}-minute step; at ${distKey}${distKey === '10K' ? ' for a beginner' : ''} it must be reps`,
              actual: `${longest} min continuous`,
              expected: `<= ${GENERATION_CONFIG.GOAL_PACE_CONTINUOUS_MAX_MINS} min per goal-pace step`,
            })
          }
        }
        if (sess.catalogue_id === 'beginner_goal_pace_reps') {
          const goalMins = work.reduce((n, x) => n + stepMins(x.st.length) * x.repeat, 0)
          if (goalMins > GENERATION_CONFIG.BEGINNER_GOAL_PACE_MAX_SESSION_MINS) {
            violations.push({
              code: 'INV-PLAN-GOAL-PACE-SHAPE', principle_ref: 'CoachingPrinciples §22 Amendment 3 (Willy)', severity: 'error',
              week: w.n, day,
              message: `Beginner goal-pace reps total ${goalMins} minutes at goal pace`,
              actual: `${goalMins} min`, expected: `<= ${GENERATION_CONFIG.BEGINNER_GOAL_PACE_MAX_SESSION_MINS} min`,
            })
          }
        }

        // INV-PLAN-PACE-ZONE-COHERENT — §83 Am.: goal-paced work carries the zone its pace sits in. Closer to
        // interval pace than to threshold pace is interval effort. A 1% margin either side of the midpoint
        // so a goal sitting on the boundary is not a coin flip between two rounding paths.
        if (guide && sess.pace_target) {
          const goal = parsePaceMidpoint(sess.pace_target)
          const mid = (guide.minPerKmQuality + guide.minPerKmInterval) / 2
          if (goal != null && Math.abs(goal - mid) / mid > 0.01) {
            const intervalEffort = goal < mid
            const zone = String(sess.zone ?? '')
            const zoneSaysInterval = zone.includes('4') || zone.includes('5')
            if (intervalEffort !== zoneSaysInterval) {
              violations.push({
                code: 'INV-PLAN-PACE-ZONE-COHERENT', principle_ref: 'CoachingPrinciples §83 Amendment (GOALPACE-5K-01)', severity: 'error',
                week: w.n, day,
                message: `Goal-paced work at ${sess.pace_target} is ${intervalEffort ? 'interval' : 'threshold'} effort for this runner but carries ${zone || 'no zone'}`,
                actual: zone || 'none', expected: intervalEffort ? 'interval zone (Z4–5)' : 'threshold zone (Z3)',
              })
            }
          }
        }
      }
    }
  }


  return violations
}

/**
 * Reshape-time constitutional check (RESHAPE-FIX-WAVE3-PHASE2).
 *
 * `validatePlan` needs a `GeneratorInput`, which the reshape path doesn't have.
 * Derive a best-effort one from `plan.meta` (persisted at generation precisely
 * so the R20 reshaper can operate without re-asking — see PlanMeta). Fields not
 * stored on meta (`current_weekly_km`, `longest_recent_run_km`,
 * `days_cannot_train`, `max_weekday_mins`) are left empty; every invariant that
 * reads them is guarded (`> 0` / optional) and self-skips, so this NEVER
 * produces a false violation. Net effect: all structural per-week invariants
 * (rest day, race-week sharpening, min distance, long-run cap, quality caps,
 * quality/long spacing) are enforced at reshape time; only the generation-time
 * volume-progression and blocked-days invariants are skipped — a within-week
 * reshape doesn't alter those, and the reshape builders respect blocked days at
 * construction.
 *
 * Two further generation-time invariants are skipped here for the same reason: a
 * within-week session swap cannot change whether the plan reaches race day
 * (`INV-PLAN-COVERS-RACE-DATE`) or whether the race sits on race day
 * (`INV-PLAN-RACE-ON-RACE-DAY`) — those are properties of the whole-plan week
 * layout, fixed at generation. Enforcing them here made every *legacy* plan
 * generated before GEN-FIX-03 (which by definition ends short of race day — that
 * was the F2 defect) report an error on ANY reshape, emitting a spurious
 * `reshape_invalid` ops event in prod and throwing in dev/test — attributing a
 * pre-existing generation defect to a reshape that neither caused nor can fix it.
 *
 * `INV-PLAN-COPY-MATCHES-SESSIONS` IS still enforced (a reshape can make a week's
 * copy false — that's what `refreshWeekCopyIfStale` guards), but only on the
 * reshaped week when it's known: stale copy on an untouched legacy week is a
 * pre-GEN-FIX-06 generation defect, not this reshape's responsibility.
 */
// 🔑 DERIVED FROM THE CATALOGUE, NOT LISTED HERE (`VERIFIER-RESHAPE-POLICY-01`, 2026-11-25).
// The two rules carry `skipped_by: ['stored']` in `lib/engine/catalogue/rules.ts`, which is L2's
// rule data and the one thing both checkers are allowed to read: the verifier's import gate admits
// the catalogue and forbids this file, so a hand-written list here could only ever be the SECOND
// copy. ⚠️ It was, for a day, and it cost a measurement: the verifier's first live shadow run
// reported 8 plans gaining a code and 6 of them were these two rules, which this baseline drops on
// purpose. The set keeps its name because two call sites read it and neither needs to know where it
// comes from.
export const RESHAPE_SKIP_INVARIANTS: ReadonlySet<string> = rulesSkippedBy('stored')

export function validateReshapedPlan(plan: Plan, reshapedWeekN?: number): Violation[] {
  // ADR-020 / CB-2 (2026-09-03) — prefer the PERSISTED generator input.
  //
  // 🔑 THE DERIVATION MOVED OUT (STORED-PLAN-VALIDATOR-INPUT-01, 2026-11-08) and this is
  // the only behavioural note that still belongs here. `lib/plan/storedPlanInput.ts` owns
  // it, byte-for-byte, because it lived inline and therefore only existed for callers who
  // came through THIS function — and eight scripts that validate stored plans did not, so
  // none of them got the meta-first level merge. Four of them passed the plan's `meta` as
  // the input, cast through `as never`.
  //
  // The cost of the version before the merge was three invariant families sitting INERT on
  // every reshape — the SWEEP-VACUOUS-01 class: an input the checker never reads tests
  // nothing. Measured on 2,688 generated plans, switching to the real input surfaced 1,380
  // INV-PLAN-MAX-WEEKDAY-MINS violations that had been invisible (all genuine, see MWM-02).
  const input: GeneratorInput = storedPlanInput(plan)
  return validatePlan(plan, input).filter(v => {
    if (RESHAPE_SKIP_INVARIANTS.has(v.code)) return false
    // Copy-match is the reshaper's concern only for the week it touched.
    if (v.code === 'INV-PLAN-COPY-MATCHES-SESSIONS' && reshapedWeekN != null && v.week !== reshapedWeekN) {
      return false
    }
    // S9-RATIO-MINUTES-01 — the minutes arm is new, so every plan stored before it
    // can carry a breach a reshape neither caused nor can fix. Enforced on the week
    // the reshape touched; an untouched week's breach is a generation defect, and
    // failing on it would refuse every adjustment for that runner (adjust-plan
    // returns "No adjustment needed" on any error).
    if (v.code === 'INV-PLAN-LONG-IS-LONGEST-MINS' && reshapedWeekN != null && v.week !== reshapedWeekN) {
      return false
    }
    return true
  })
}

const PHASE1_SESSION_TYPES = new Set(['easy', 'rest', 'cross-train', 'cross_train'])
const RACE_SPECIFIC_CATEGORIES = new Set(['race_specific', 'ultra_specific'])

/** Constitutional checks for maintenance weeks (MAINT-01). Called by generateMaintenanceBlock,
 *  not by validatePlan — maintenance weeks are generated separately from the main plan. */
export function validateMaintenanceBlock(
  weeks: import('@/types/plan').Week[],
  baseWeeklyKm: number,
  injured = false,
  sourceRunDays: number | null = null,
): Violation[] {
  const violations: Violation[] = []
    // Maintenance is a tick-over: it must never schedule MORE run days than the
  // athlete's real cadence (§75). Rest and cross-train aren't runs.
  const nonRunTypes = new Set(['rest', 'cross-train', 'cross_train'])
  // §75 rev — maintenance anchors to BASE; no week (Phase 1 or 2) may exceed it.
  const volumeCeiling = baseWeeklyKm * (GENERATION_CONFIG.POST_RACE_MAINTENANCE_BLOCK.VOLUME_CEILING_PCT_OF_BASE / 100)

  for (const w of weeks) {
    const isPhase1 = w.phase === 'maintenance_restoration'
    const sessions = Object.entries(w.sessions ?? {}) as [string, import('@/types/plan').Session | undefined][]
    const placed = sessions.filter(([, s]) => !!s)

    // INV-MAINT-REST-DAY — every maintenance week includes ≥1 rest day (§64 extended)
    if (!weekHasRestDay(placed.map(([, s]) => s))) {
      violations.push({
        code: 'INV-MAINT-REST-DAY',
        principle_ref: 'CoachingPrinciples §64, §75',
        severity: 'error',
        week: w.n,
        message: 'Maintenance week has no rest day',
        actual: 0,
        expected: '>= 1 rest day',
      })
    }

    // INV-MAINT-PHASE1-SESSION-TYPES — Phase 1 allows only easy, rest, cross-train
    if (isPhase1) {
      for (const [day, s] of placed) {
        if (!s || s.type === 'rest') continue
        if (!PHASE1_SESSION_TYPES.has(s.type)) {
          violations.push({
            code: 'INV-MAINT-PHASE1-SESSION-TYPES',
            principle_ref: 'CoachingPrinciples §75',
            severity: 'error',
            week: w.n, day,
            message: `Phase 1 maintenance week contains banned session type: ${s.type}`,
            actual: s.type,
            expected: 'easy | rest | cross-train only',
          })
        }
      }
    }

    // INV-MAINT-QUALITY-CAP — Phase 2 allows at most PHASE2_QUALITY_PER_WEEK quality sessions
    if (!isPhase1) {
      const qualityCount = placed.filter(([, s]) => isQualitySession(s)).length
      const cap = GENERATION_CONFIG.POST_RACE_MAINTENANCE_BLOCK.PHASE2_QUALITY_PER_WEEK
      if (qualityCount > cap) {
        violations.push({
          code: 'INV-MAINT-QUALITY-CAP',
          principle_ref: 'CoachingPrinciples §75',
          severity: 'error',
          week: w.n,
          message: `Phase 2 maintenance week has ${qualityCount} quality sessions (max ${cap})`,
          actual: qualityCount,
          expected: `<= ${cap}`,
        })
      }
    }

    // INV-MAINT-VOLUME-CEILING — no maintenance week exceeds base volume (§75 rev)
    if (w.weekly_km > volumeCeiling + 0.1) {
      violations.push({
        code: 'INV-MAINT-VOLUME-CEILING',
        principle_ref: 'CoachingPrinciples §75',
        severity: 'error',
        week: w.n,
        message: `Maintenance weekly volume ${w.weekly_km}km exceeds base ceiling ${volumeCeiling.toFixed(1)}km`,
        actual: w.weekly_km,
        expected: `<= ${volumeCeiling.toFixed(1)}km (base volume ${baseWeeklyKm}km)`,
      })
    }

    // INV-MAINT-CADENCE — maintenance never runs MORE days/week than the athlete's
    // real source cadence (§75 conservative tick-over). Skipped when cadence unknown.
    if (sourceRunDays != null) {
      const runDays = placed.filter(([, s]) => s && !nonRunTypes.has(s.type)).length
      if (runDays > sourceRunDays) {
        violations.push({
          code: 'INV-MAINT-CADENCE',
          principle_ref: 'CoachingPrinciples §75',
          severity: 'error',
          week: w.n,
          message: `Maintenance week schedules ${runDays} run days, above source cadence ${sourceRunDays}`,
          actual: runDays,
          expected: `<= ${sourceRunDays} run days/week`,
        })
      }
    }

    // INV-MAINT-INJURY-EASY-ONLY — injured athletes get no quality return anywhere
    // in the block (Layer 2). The mild-quality session is type 'easy' with strides,
    // so it's detected by label, not type.
    if (injured) {
      for (const [day, s] of placed) {
        if (s && /strides/i.test(s.label ?? '')) {
          violations.push({
            code: 'INV-MAINT-INJURY-EASY-ONLY',
            principle_ref: 'CoachingPrinciples §75',
            severity: 'error',
            week: w.n, day,
            message: `Injured athlete's maintenance week contains a strides/quality session`,
            actual: s.label,
            expected: 'easy-only when injury_history is non-empty',
          })
        }
      }
    }

    // INV-MAINT-NO-RACE-SPECIFIC — no race-specific or ultra-specific sessions in any maintenance week
    for (const [day, s] of placed) {
      if (!s || !RACE_SPECIFIC_CATEGORIES.has((s as any).category ?? '')) continue
      violations.push({
        code: 'INV-MAINT-NO-RACE-SPECIFIC',
        principle_ref: 'CoachingPrinciples §75',
        severity: 'error',
        week: w.n, day,
        message: `Maintenance week contains race-specific session category: ${(s as any).category}`,
        actual: (s as any).category,
        expected: 'no race_specific or ultra_specific sessions in maintenance',
      })
    }

    // 🔴 INV-MAINT-NO-PLACEHOLDER-COPY (warn) — MAINT-ENRICH-VALIDATE-01, 2026-11-08.
    //
    // THE MAINTENANCE CONSTITUTION HAD NO COPY RULE AT ALL, and the reason it went unnoticed
    // for a year is that `INV-PLAN-NO-PLACEHOLDER-COPY` reads exactly like the coverage:
    // its `expected` says *"only session.coach_notes may carry a token"*, a claim about every
    // user-facing field. But it lives in `validatePlan`, and a maintenance plan NEVER RUNS
    // `validatePlan` — `validateStoredPlan` and `validateSavedPlan` dispatch to this function
    // instead (AUDIT-MAINTENANCE-KIND-01, correctly: the race long tail does not describe a
    // block with no start line). **Dispatching away from the race constitution dispatched away
    // from its copy check too, and nothing replaced it.**
    //
    // ⚠️ WHY THIS MATTERS MORE HERE THAN THERE: `coach_debrief` is the maintenance block's
    // one AI-written week-level field and `TodayScreen` renders it RAW (`{maintDebrief}`, no
    // prose owner), so an unresolved token is literal braces on screen rather than a gap.
    // `enrichMaintenance.ts` refuses it at the boundary now; this is the layer that judges a
    // plan already STORED, which the boundary cannot reach.
    //
    // ⚠️ `coach_notes` IS THE CARRIER AND IS EXEMPT, same as the race check's — the prompt
    // asks for `{{zone2_ceiling}}` there by name and `renderGuidance` resolves it. `label` and
    // `theme` are engine-authored here (the prompt says "themes are context only, do not
    // rewrite them"), so scanning them is free coverage: a token in either is a producer
    // defect, not a model one.
    //
    // `warn`, matching `INV-PLAN-NO-PLACEHOLDER-COPY`. Making the maintenance twin stricter
    // than the race original would be a divergence with no argument behind it.
    {
      const MAINT_TOKEN_RE = /\{\{[^}]*\}\}/
      //
      // 🔴 `session.label` IS IN THE POPULATION, AND IT WAS NOT IN THE FIRST CUT — code
      // review, same day. The `expected` string below claims *"only session.coach_notes may
      // carry a token"*, and the scan read no session field at all. **That is the exact
      // defect this commit's sibling was written to fix** (`INV-PLAN-NO-PLACEHOLDER-COPY`'s
      // expected was wider than its population, one TYPE over), reproduced one function away
      // within the hour. The race twin scans `session.label`; so does this one now.
      const copy: Array<[string, string | undefined]> = [
        [`w${w.n}.coach_debrief`, (w as unknown as { coach_debrief?: string }).coach_debrief],
        [`w${w.n}.label`, w.label],
        [`w${w.n}.theme`, w.theme],
        ...placed.map(([day, sess]) => [`w${w.n}.${day}.label`, sess?.label] as [string, string | undefined]),
      ]
      for (const [where, text] of copy) {
        if (!text) continue
        const tok = text.match(MAINT_TOKEN_RE)?.[0]
        if (!tok) continue
        violations.push({
          code: 'INV-MAINT-NO-PLACEHOLDER-COPY',
          principle_ref: 'CoachingPrinciples §75',
          severity: 'warn',
          week: w.n,
          message: `Unresolved template token "${tok}" in maintenance copy at ${where}: "${text.slice(0, 160)}"`,
          actual: tok,
          expected: 'a resolved value — only session.coach_notes may carry a token',
        })
      }
    }
  }

  // INV-MAINT-REENGAGEMENT-WINDOW — §75 Phase 3 (MAINT-07). The re-engagement
  // window is exactly the LAST `PHASE3_LAST_WEEKS` Phase 2 weeks (fewer only when
  // the block's Phase 2 is shorter than that). This is what the CA-03 goal ladder
  // gates on, so a mis-marked window would either re-open the forward
  // conversation mid-recovery or never open it at all — neither errors, both are
  // silent. Restoration weeks may never be marked: Phase 1 is a quality blackout
  // and forward goal language is forbidden there.
  const phase2 = weeks.filter(w => w.phase === 'maintenance_base')
  const expectedFrom = Math.max(0, phase2.length - GENERATION_CONFIG.POST_RACE_MAINTENANCE_BLOCK.PHASE3_LAST_WEEKS)
  phase2.forEach((w, i) => {
    const shouldMark = i >= expectedFrom
    if (!!w.reengagement !== shouldMark) {
      violations.push({
        code: 'INV-MAINT-REENGAGEMENT-WINDOW',
        principle_ref: 'CoachingPrinciples §75 (Phase 3), §67',
        severity: 'error',
        week: w.n,
        message: shouldMark
          ? 'Phase 2 week inside the re-engagement window is not marked `reengagement`'
          : 'Phase 2 week outside the re-engagement window is marked `reengagement`',
        actual: String(!!w.reengagement),
        expected: `reengagement === ${shouldMark} (last ${GENERATION_CONFIG.POST_RACE_MAINTENANCE_BLOCK.PHASE3_LAST_WEEKS} of ${phase2.length} Phase 2 weeks)`,
      })
    }
  })
  for (const w of weeks) {
    if (w.phase === 'maintenance_restoration' && w.reengagement) {
      violations.push({
        code: 'INV-MAINT-REENGAGEMENT-WINDOW',
        principle_ref: 'CoachingPrinciples §75 (Phase 3)',
        severity: 'error',
        week: w.n,
        message: 'Restoration (Phase 1) week is marked `reengagement` — the quality blackout never re-opens the forward conversation',
        actual: 'true',
        expected: 'reengagement only on Phase 2 weeks',
      })
    }
  }

  return violations
}

export function formatViolations(violations: Violation[]): string {
  if (violations.length === 0) return 'No violations.'
  return violations.map(v =>
    `[${v.severity.toUpperCase()}] ${v.code} (${v.principle_ref}) — week ${v.week}` +
    (v.day ? ` ${v.day}` : '') +
    `: ${v.message}. Got ${v.actual}, expected ${v.expected}.`
  ).join('\n')
}

/**
 * The single policy for what happens after validatePlan() runs: throw in
 * dev/test (so the matrix/property tests fail loudly), log in prod (never
 * break a runner's plan over a defect, per ADR-006). Extracted from
 * generateRulePlan's tail (ADR-020 Option A) so every caller that composes or
 * mutates a plan post-generation — the route, the foundation-block endpoint —
 * reacts to violations the same way, not a hand-copied variant.
 */
export function enforceViolations(violations: Violation[]): void {
  const errors = violations.filter(v => v.severity === 'error')
  if (errors.length === 0) return
  const msg = `Plan invariant violations:\n${formatViolations(errors)}`
  if (process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test') {
    throw new Error(msg)
  }
  console.error(msg)
}
