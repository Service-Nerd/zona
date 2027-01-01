// THE RUNNER'S VDOT, LEVELS AND FALLBACK PACE GUIDE — a shared owner L1 and L3 both read (ADR-027 B4w,
// `ADR027-B4W-PACE-LEVEL`, after code review).
//
// These moved out of `ruleEngine.ts` into L3's `paceLevel.ts`, and L1's `buildRunnerProfile` then imported L3
// directly: an UPWARD import (ARCH-ENG-001 is "downward only"), and the first planner module to read
// `RunnerProfile` would have closed a cycle no arm checks. L1 already reads its other inputs from `lib/plan`
// owners (`startVolume`, `paceBands`, `length`), so these join them. Unchanged; `now` is REQUIRED because neither
// L1 nor L3 reads the clock (ARCH-ENG-005) — the wall-clock default lives in `ruleEngine.ts`'s wrappers.
import type { GeneratorInput, BenchmarkInput } from '@/types/plan'
import { parseDateLocal } from '@/lib/plan/length'
import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import { resolveLevels, type FitnessLevel, type ResolvedLevels } from '@/lib/plan/fitnessAssessment'
import { paceAtFraction, paceBandStr, paceRangeStr, vdotAtPace, VDOT_FRACTIONS } from '@/lib/plan/paceBands'
import type { PaceGuide } from '@/lib/plan/paceBands'
import { parseBenchmarkTime, calcVDOT } from '@/lib/plan/vdot'

// VDOT training pace fractions (Jack Daniels E/T/I)
// Easy: 59–74% VO2max. Tempo: 83–88%. Interval (vVO2max): 95–100%.
//
// CoachingPrinciples §10 + §19 doctrine (R2/H-01, Stance B): the conservatism
// discount applies to easy and threshold paces — the bands where "going hard
// on easy days" risk lives. Interval (VO2max) sessions are short, structured,
// with full recovery; they are MEANT to be hard. Discounting them produces
// under-stimulus. So the discounted VDOT drives easy/threshold paces; the raw
// benchmark VDOT drives interval paces.
// EXPORTED for measurement only (HM-ANCHOR-VS-GOAL-01, 2026-09-22). No
// behaviour delta: the `export` keyword is the whole change.
//
// ⚠️ IT IS EXPORTED SO THAT NOBODY RECOMPUTES IT. A board-evidence script needs
// the runner's threshold pace, and the plan does not carry a PaceGuide — only
// `meta.vdot` and `meta.vdot_training_anchor`, which are this function's own two
// arguments. Reconstructing the bands from the VDOT fractions in a script is the
// second-copy-that-drifts class this repo has recorded five times; calling the
// producer with the producer's own recorded inputs is not.

export function calcVDOTFromBenchmark(b: BenchmarkInput): number {
  const mins = parseBenchmarkTime(b.time)
  return calcVDOT(b.distance_km, mins)
}

// VDOT conservatism (CoachingPrinciples §10, §42) — protects users from
// training at peak race-day output. Discount = base 3% + staleness ramp, capped at MAX. An UNDATED
// benchmark keeps the base and is DECLARED rather than priced (§10 Am., 2026-11-16 — see below).
// Surfaced in plan.meta.vdot_discount_applied_pct.
export function applyVdotDiscount(rawVdot: number, b: BenchmarkInput, today: Date): { vdot: number; discountPct: number } {
  let discountPct: number = GENERATION_CONFIG.VDOT_CONSERVATIVE_DISCOUNT_PCT
  if (b.benchmark_date) {
    const bDate = parseDateLocal(b.benchmark_date)
    const weeksAgo = (today.getTime() - bDate.getTime()) / (1000 * 60 * 60 * 24 * 7)
    const fresh = GENERATION_CONFIG.VDOT_STALENESS_FRESH_WEEKS
    if (weeksAgo > fresh) {
      const extraBlocks = Math.floor((weeksAgo - fresh) / 4) + 1
      discountPct += extraBlocks * GENERATION_CONFIG.VDOT_STALENESS_PER_4WK_PCT
    }
    discountPct = Math.min(discountPct, GENERATION_CONFIG.VDOT_STALENESS_MAX_DISCOUNT_PCT)
  }
  // 🔑 §10 AMENDMENT (Coaching Board 2026-11-16, BENCHMARK-DATELESS-FRESH-01) — WHY THERE IS NO
  // `else` HERE, WRITTEN DOWN BECAUSE ONE WAS BUILT AND REVERTED THE SAME DAY.
  //
  // A benchmark with no date keeps the 3% base, and that reads like a bug: the runner the engine
  // knows least about receives its LEAST conservative figure. 📐 8 of 23 live benchmark plans carry
  // no date, the founder's 2026 plan on a 2024 10K among them.
  //
  // 🔴 AND THE FIX IS NOT A NUMBER HERE. The ceiling was built, measured and reverted:
  //   · §10's own `VDOT-STALENESS-CURVE-01` (2026-11-07) holds the ramp's SHAPE to be INSUFFICIENT
  //     EVIDENCE (re-open trigger 20+ benchmarked runners at ≥ 8 weeks of logged runs; measured 10),
  //     so pricing an UNKNOWN age through that curve is a new application of it, not a reading of it.
  //   · Measured on production: all 8 dateless plans were built within 143 DAYS, six within 54. The
  //     ceiling is the 964-day figure, so applying it would be wrong IN FACT for six of eight, not
  //     merely unevidenced.
  //   · ⚕️ Sims: it penalises a runner for a field the product never required.
  //   · And the plan's own build date bounds the age only from BELOW, so it cannot price it either.
  //
  // 🔑 The engine has no information about this race's age. The honest act is to DECLARE the unknown
  // (`INV-PLAN-VDOT-DISCOUNT-DATELESS`, `warn`) and to ASK — since `BENCHMARK-DATE-REQUIRED-01`
  // (built 2026-12-07) `benchmarkFromFields` builds nothing without a date OR a `benchmark_date_unknown`
  // stamp, so a NEW wizard plan's dateless benchmark is either declared by the runner ('declared') or the
  // app's own HealthKit estimate ('estimate'). Plans stored before that carry no stamp and are still read
  // here (e.g. /api/race-times). Every case prices exactly as an absent date. Not to invent a figure.
  return { vdot: rawVdot * (1 - discountPct / 100), discountPct }
}

/**
 * THE SINGLE PRODUCER of "what VDOT is this runner's plan priced from".
 *
 * Extracted from `buildRulePlanOnce`, where it was an IIFE assigning to two
 * closure variables. It is exported because the refusal telemetry needs the same
 * answer without generating a plan (REFUSAL-TELEMETRY-LEVEL-01), and a second
 * copy of a four-line derivation is how the `deloadCadence` family starts.
 *
 * ⚠️ `applyVdotDiscount` is handed the caller's `now`, NOT a plan's `today` override.
 * Generation's `now` is the wall clock (`ruleEngine.ts`'s `wallClock()`), deliberately:
 * the staleness ramp measures how long ago the runner actually ran, which is a fact
 * about the wall clock, not about the plan's anchoring. Changing it would reprice
 * every stale-benchmark plan.
 *
 * `now` (ADR027-B2-PROFILE): the instant the ramp is measured at. REQUIRED here, because
 * neither L1 nor L3 reads the clock (ARCH-ENG-005); the wall-clock default lives in the
 * `ruleEngine.ts` wrapper, so every existing caller is unchanged (B4w).
 */
export function vdotFor(input: Pick<GeneratorInput, 'benchmark'>, now: Date): {
  vdot?: number
  /** Undiscounted — interval paces use it (§10/§19 Stance B). */
  vdotRaw?: number
  discountPct: number
} {
  if (!input.benchmark) return { discountPct: 0 }
  const raw = calcVDOTFromBenchmark(input.benchmark)
  if (!Number.isFinite(raw) || raw <= 0) return { discountPct: 0 }
  const { vdot, discountPct } = applyVdotDiscount(raw, input.benchmark, now)
  return { vdot, vdotRaw: raw, discountPct }
}

/**
 * THE LEVELS, for a caller that holds an input but is not generating a plan —
 * principally the designed-refusal telemetry, which needs to know WHICH runners
 * the engine turns away.
 *
 * It composes the two owners and adds nothing: `vdotFor` then `resolveLevels`.
 */
export function derivedLevelsFor(input: GeneratorInput, now: Date): ResolvedLevels {
  return resolveLevels(input, vdotFor(input, now).vdot)
}

// ─── Tanaka max HR formula ────────────────────────────────────────────────────
// tanakaMaxHR now lives in ./maxHrGuard (single owner shared with the client zone
// display) and is imported at the top of this file.

// ─── Fitness level derivation ─────────────────────────────────────────────────
// FITNESS_RANK, fitnessFromVdot, fitnessFromVolume, assessFitness moved to
// ./fitnessAssessment (single owner, client-safe, shared with the wizard). §79.

// ─── Zone computation ─────────────────────────────────────────────────────────
// Dual-anchor: pace is primary; HR is the governor on hills, heat, and fatigue.
// Karvonen when resting HR is known; %MaxHR otherwise.
//
// All boundary percentages live in GENERATION_CONFIG.ZONES (see ADR-009).
// Easy ceiling = top of Z2. Quality (threshold) = Z3. Intervals (VO2max) = Z4–Z5.
// Forward-compat: a future paid "zone method selector" feature swaps the table
// based on user_settings.zone_method. See zone-rules.md.

// ─── HR zone fallback hierarchy (CoachingPrinciples §50, L-03) ────────────────
// MOVED to ./hrZones (BASEBUILD-ZONE-CEILING-01, 2026-10-10) so the SECOND plan
// producer can reach it. `generateBaseBuildPlan` built its meta from scratch and
// never computed zones, so base-build sessions carried a Zone 2 LABEL with no
// `hr_target` behind it — §84 Am.1 inverted. Single owner, two callers.

// ─── Pace guides by fitness level (fallback when no benchmark) ─────────────────

/**
 * CV pace as a ratio of T pace (§85).
 *
 * DERIVED, never a column in `NO_BENCHMARK_PACES`. Pace is inversely proportional
 * to velocity, so CV pace = T pace x (T fraction / CV fraction) = 0.855/0.90.
 * Deriving it means the fallback table can never drift into the one ordering
 * that would be incoherent — CV slower than T, or faster than I — which a
 * hand-maintained fourth column eventually would. Same reason the VDOT path
 * computes all four bands from one VDOT rather than storing them.
 */
const CV_PACE_RATIO_OF_T = 0.855 / 0.90

/** The interval bands written on plans built before §136, [fast, slow, centre]. History, never prescribed: only for reading what a stored plan was priced at. */
const TYPED_INTERVALS_BEFORE_136: Record<FitnessLevel, readonly [number, number, number]> = {
  beginner: [5.5, 6.5, 6.0], intermediate: [4.5, 5.0, 4.75], experienced: [3 + 50 / 60, 4 + 20 / 60, 4.05],
}

/**
 * The level guide a STORED plan with no race time was priced from. A plan without `level_paced` carries the old interval
 * band, and a time trial re-prices a session only when its band is the one its guide produced, so the new band here
 * would leave every interval session on a live plan at its old pace.
 */
export function storedFallbackPace(fitness: FitnessLevel, meta: { level_paced?: true }): PaceGuide {
  const guide = buildFallbackPace(fitness)
  if (meta.level_paced) return guide
  const [fast, slow, centre] = TYPED_INTERVALS_BEFORE_136[fitness]
  return { ...guide, intervalPaceStr: paceRangeStr(fast, slow), minPerKmInterval: centre }
}

export function buildFallbackPace(fitness: FitnessLevel): PaceGuide {
  const row = GENERATION_CONFIG.NO_BENCHMARK_PACES[fitness]
  const tFraction = (VDOT_FRACTIONS.T[0] + VDOT_FRACTIONS.T[1]) / 2
  // §136 — the fitness this row's threshold pace implies, and the interval band that fitness can run. The interval column
  // used to be typed by hand and asked for 104–111% of VO2max; a runner with a race time was never asked for more than 100%.
  const impliedVdot = vdotAtPace(row.threshold_centre, tFraction)
  const iFast = paceAtFraction(impliedVdot, VDOT_FRACTIONS.I[1])
  const iSlow = paceAtFraction(impliedVdot, VDOT_FRACTIONS.I[0])
  const base = {
    easyPaceStr:     paceRangeStr(row.easy[0], row.easy[1]),           minPerKmEasy:     row.easy_centre,
    qualityPaceStr:  paceRangeStr(row.threshold[0], row.threshold[1]), minPerKmQuality:  row.threshold_centre,
    intervalPaceStr: paceRangeStr(iFast, iSlow),                       minPerKmInterval: (iFast + iSlow) / 2,
  }
  const cvMins = base.minPerKmQuality * CV_PACE_RATIO_OF_T
  // Marathon and HM segment paces derived from quality pace midpoint + offset.
  // Beginners: null — no pace segments prescribed. (CoachingPrinciples §24b)
  let marathonPaceStr: string | null = null
  let hmPaceStr:       string | null = null
  let hmMins:          number | null = null  // centre of hmPaceStr; kept so the band and its centre cannot drift
  let mpMins:          number | null = null  // ditto for marathonPaceStr
  if (fitness === 'intermediate') {
    mpMins          = base.minPerKmQuality + 0.50
    marathonPaceStr = paceBandStr(mpMins,                            3)  // +30s/km
    hmMins          = base.minPerKmQuality + 0.25
    hmPaceStr       = paceBandStr(hmMins,                            3)  // +15s/km
  } else if (fitness === 'experienced') {
    mpMins          = base.minPerKmQuality + (25 / 60)
    marathonPaceStr = paceBandStr(mpMins,                            3)  // +25s/km
    hmMins          = base.minPerKmQuality + (12 / 60)
    hmPaceStr       = paceBandStr(hmMins,                            3)  // +12s/km
  }
  return {
    ...base,
    cvPaceStr:  paceBandStr(cvMins, 2),
    minPerKmCV: cvMins,
    marathonPaceStr, hmPaceStr,
    minPerKmMarathon: mpMins, minPerKmHM: hmMins,
    source: 'fitness_level',
    // ADR-026 — no measured VDOT. Absence written as absence, not 0.
    vdot: null,
    // §84 Amendment 3 — the VDOT this table's T pace implies (≈ 27.6 / 35.4 / 42.1), for the HR band only, so the band
    // and the pace beside it are one derivation (ADR-026 R1). 1dp, as recalibration stores a VDOT.
    // §84 Amendment 4 (FOUNDER-PLAN-REVIEW-01 Q5): NOT for a beginner. ADR-026 was accepted with beginners excluded
    // pending §24b, and Am. 3 did not carry that condition: a 5K beginner's first threshold session read Zone 4.
    ...(fitness === 'beginner' ? {} : {
      vdotEstimate: Math.round(impliedVdot * 10) / 10,
    }),
  }
}

// ─── Phase distribution ───────────────────────────────────────────────────────
// MOVED TO L3 (ADR-027 B4a). `composeBlocks` in `lib/engine/planner/composeBlocks.ts` is the
// single owner of how many weeks of base / build / peak / taper a race plan gets, and it also
// owns §97's `shortOnRamp` predicate, which used to be derived at this file's one call site.
// L3 is the PRODUCER, so a copy here would be two derivations of one number (DELOAD-OWNER-01).
// The arithmetic is unchanged; `npm run verify:parity` is the gate for that claim.
