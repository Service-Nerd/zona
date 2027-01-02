// What is left of the old constitutional checker after ADR-027 B8 deleted `validatePlan`: the `Violation` shape,
// the invariant code register, `enforceViolations` (throws on an error, or on a rule that could not be evaluated,
// in development and test; logs in production) and a few helpers other modules import. The checks themselves are
// the verifier's (`lib/engine/verifier/verifyPlan.ts`), reached through the gate (`lib/engine/gate.ts`).
// See docs/canonical/plan-invariants.md.

import { rulesSkippedBy } from '@/lib/engine/catalogue/rules'
import { isLongRun } from './sessionRole'
import { COPY_CLAIMS_INTENSITY_NAMED, COPY_CLAIMS_INTENSITY_IMPLIED, COPY_CLAIMS_HARD, withoutNonClaimClauses, copyClaimsIntensity } from './copyClaims'
export { COPY_CLAIMS_INTENSITY_NAMED, COPY_CLAIMS_INTENSITY_IMPLIED, COPY_CLAIMS_HARD, withoutNonClaimClauses, copyClaimsIntensity }

export type Severity = 'error' | 'warn'

// Registry of every invariant code. `scripts/r2-coverage-check.ts` holds it equal to the
// rules the gate emits (`gateRuleIds`) in both directions — a code here without an
// emitter, or an emitter without a code here, is a defect.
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
  'INV-PLAN-STEPBACK-NOT-BESIDE-DELOAD',
  'INV-PLAN-VOLUME-SHORTFALL-DECLARED',
  'INV-PLAN-STRUCTURED-OVERRUN-DECLARED',
  'INV-PLAN-WEEKDAY-OVERRUN-DECLARED',
  'INV-PLAN-EASY-FLOOR-PROTECTION-DECLARED',
  'INV-PLAN-HELD-LONG-RUN-BOUNDED',
  'INV-PLAN-DELOAD-RETURN-RAMP',
  'INV-PLAN-DELOAD-EASY-YIELDS',
  'INV-PLAN-LR-NEW-TERRITORY',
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
  'INV-PLAN-NO-BENCHMARK-PACES',
  'INV-PLAN-INJURY-RECENCY-SCOPE',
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
  'INV-PLAN-RACE-WEEK-EASY-ORDER',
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
  'INV-PLAN-TAPER-EASY-NON-INCREASING',
  'INV-PLAN-EFFORT-DISTANCE-FITS-DURATION',
  'INV-PLAN-TENDON-ONSET-EASY-HELD',
  'INV-PLAN-MASTERS-LOADING-RUN-BOUNDED',
  'INV-PLAN-UNCOVERED-RUNWAY-DECLARED',
  'INV-PLAN-SHORT-OPENING-BLOCK-DECLARED',
  'INV-PLAN-GOAL-PAST-CV-DECLARED',
  'INV-PLAN-GOAL-PACE-REACHABLE',
  'INV-PLAN-UNBENCHMARKED-GOAL-BOUNDED',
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
  'INV-PLAN-LR-DELOAD-REBOUND',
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
  'INV-PLAN-ADJUSTMENT-STAMP-TRUE',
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
  'INV-PLAN-ONRAMP-LONG-RUN',
  'INV-PLAN-ONRAMP-DELIVERED-MATCHES',
  'INV-PLAN-ONRAMP-LR-SHARE',
  'INV-PLAN-ONRAMP-PRICED',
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
  ramp?: { rise_pct: number; cap_pct: number; scope: 'week' | 'non_long'; driver?: import('@/lib/engine/verifier/verifyPlan').RampDriver }
  /** How bad the breach is, each number larger for worse, for a rule whose size a reshape can lower without curing it.
   *  Read by `classifyReshapeViolations` only. */
  breach?: number[]
  /** Set by the gate when the rule could not be evaluated (it threw). Not a breach and not a pass: each caller
   *  decides what an unchecked rule means for it (VERIFIER-DETAIL-CARRIES-VALUE-01). */
  unverified?: true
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

// §1's quality count lives in `./qualityCounts` (ADR-027 B4y): the planner's yield reads the same definition.
import { isRunningSession, planQualityCounts } from './qualityCounts'
export { isRunningSession, planQualityCounts }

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
  // An unevaluated rule is enforced like an error whatever its catalogue severity: a crashed soft rule is a check
  // that did not run, not a warning (code review, ADR-027 B8).
  const errors = violations.filter(v => v.severity === 'error' || v.unverified)
  if (errors.length === 0) return
  const msg = `Plan invariant violations:\n${formatViolations(errors)}`
  if (process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test') {
    throw new Error(msg)
  }
  console.error(msg)
}
