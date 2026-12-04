// ADR-027 B4 (`ADR027-B4W-PACE-LEVEL`, 2026-12-04): THE RUNNER'S PACE AND LEVEL, moved out of `ruleEngine.ts`
// unchanged. VDOT from a benchmark and its §10 discount, §79's two levels, the fallback pace guide, the returning-runner
// and injury predicates, §80's race-fitness pace and the goal-pace string. `ruleEngine.ts` re-exports the public
// names so its importers are unchanged. A pure move; `verify:parity` is the proof. ARCH-ENG-001: imports nothing
// from `ruleEngine.ts`.
import type { GeneratorInput, BenchmarkInput } from '@/types/plan'
import { parseDateLocal } from '@/lib/plan/length'
import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import { resolveLevels, type FitnessLevel, type ResolvedLevels } from '@/lib/plan/fitnessAssessment'
import { hasVolumeCappedInjuryHistory } from '@/lib/plan/injuryScope'
import { normaliseDays } from '@/lib/plan/days'
import { formatPace, paceBandStr } from '@/lib/plan/paceBands'
import type { PaceGuide } from '@/lib/plan/paceBands'
import { racePaceMinPerKm } from '@/lib/plan/aerobicEstimate'
import { parseBenchmarkTime, calcVDOT } from '@/lib/plan/vdot'
import type { Day } from '@/lib/plan/days'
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
  // (`INV-PLAN-VDOT-DISCOUNT-DATELESS`, `warn`) and to ASK — `benchmarkFromFields` does
  // `v.date ? { benchmark_date: v.date } : {}`, so the wizard asks for the date and does not require
  // it (`BENCHMARK-DATE-REQUIRED-01`, Design Board then founder). Not to invent a figure here.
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
 * ⚠️ `applyVdotDiscount` is handed `new Date()`, NOT a plan's `today` override.
 * That was true before the extraction and is preserved deliberately: the
 * staleness ramp measures how long ago the runner actually ran, which is a fact
 * about the wall clock, not about the plan's anchoring. Changing it would reprice
 * every stale-benchmark plan.
 *
 * `now` (ADR027-B2-PROFILE): the instant the ramp is measured at. REQUIRED here, because
 * `lib/engine` reads no clock (ARCH-ENG-005); the wall-clock default lives in the
 * `ruleEngine.ts` re-export, so every existing caller is unchanged (B4w).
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

// CV is deliberately absent here and derived in buildFallbackPace — see CV_PACE_RATIO_OF_T.
// `vdot` is omitted alongside `source`: this table IS the no-VDOT path (ADR-026).
const PACE_GUIDE: Record<FitnessLevel, Omit<PaceGuide, 'source' | 'vdot' | 'marathonPaceStr' | 'hmPaceStr' | 'cvPaceStr' | 'minPerKmCV' | 'minPerKmMarathon' | 'minPerKmHM'>> = {
  beginner:     { easyPaceStr: '7:30–9:00 /km', qualityPaceStr: '6:30–7:30 /km', intervalPaceStr: '5:30–6:30 /km', minPerKmEasy: 8.0,  minPerKmQuality: 7.0,  minPerKmInterval: 6.0 },
  intermediate: { easyPaceStr: '6:30–7:30 /km', qualityPaceStr: '5:30–6:00 /km', intervalPaceStr: '4:30–5:00 /km', minPerKmEasy: 7.0,  minPerKmQuality: 5.75, minPerKmInterval: 4.75 },
  experienced:  { easyPaceStr: '5:45–6:45 /km', qualityPaceStr: '4:45–5:20 /km', intervalPaceStr: '3:50–4:20 /km', minPerKmEasy: 6.25, minPerKmQuality: 5.0,  minPerKmInterval: 4.05 },
}

/**
 * CV pace as a ratio of T pace (§85).
 *
 * DERIVED, never a fourth column in PACE_GUIDE. Pace is inversely proportional
 * to velocity, so CV pace = T pace x (T fraction / CV fraction) = 0.855/0.90.
 * Deriving it means the fallback table can never drift into the one ordering
 * that would be incoherent — CV slower than T, or faster than I — which a
 * hand-maintained fourth column eventually would. Same reason the VDOT path
 * computes all four bands from one VDOT rather than storing them.
 */
const CV_PACE_RATIO_OF_T = 0.855 / 0.90

export function buildFallbackPace(fitness: FitnessLevel): PaceGuide {
  const base = PACE_GUIDE[fitness]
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
    // ADR-026 — no VDOT, so no anchor-derived HR band. Absence written as absence, not 0.
    vdot: null,
  }
}

// ─── Phase distribution ───────────────────────────────────────────────────────
// MOVED TO L3 (ADR-027 B4a). `composeBlocks` in `lib/engine/planner/composeBlocks.ts` is the
// single owner of how many weeks of base / build / peak / taper a race plan gets, and it also
// owns §97's `shortOnRamp` predicate, which used to be derived at this file's one call site.
// L3 is the PRODUCER, so a copy here would be two derivations of one number (DELOAD-OWNER-01).
// The arithmetic is unchanged; `npm run verify:parity` is the gate for that claim.

// ─── Weekly volume sequence ───────────────────────────────────────────────────

// Detects a returning runner: deep training history (>2 years) AND current
// weekly volume well below typical for fitness level. CoachingPrinciples §2.
export function isReturningRunner(input: GeneratorInput, peakKm: number): boolean {
  const isExperienced = input.training_age === '2-5yr' || input.training_age === '5yr+'
  const threshold = peakKm * GENERATION_CONFIG.RETURNING_RUNNER_VOLUME_THRESHOLD_PCT / 100
  const lowVolume = input.current_weekly_km < threshold
  return isExperienced && lowVolume
}

// ─── Weekly volume curve ──────────────────────────────────────────────────────
// MOVED TO L3 (ADR-027 B4b). `composeWeekVolumes` in `lib/engine/planner/composeWeekVolumes.ts`
// is the single owner of how many km each week carries — ramp, deloads, §2's cap and its injury
// tightening, the bounceback, the peak clamp, the taper step-down and §31's `compressed` verdict.
// `getPhaseForWeek` moved too, to `composeBlocks.ts`, beside the phase table it reads.
// The arithmetic is unchanged; the gate is the exhaustive equivalence diff recorded in
// `docs/contracts/engine.md § L3` (76,032 cases, 0 differences, falsified three ways).
// ⚠️ `verify:parity` is IDENTICAL over 6,210 and reaches the injury branches (its grid sweeps
// `['Knee']` and `['Shin splints']`); what it cannot reach is the returning-runner allowance, which
// needs a `training_age` it never sets.

// ─── Day utilities ────────────────────────────────────────────────────────────

// 🔴 `DAY_INDEX` DELETED (ADR-027 B4s). B4m's header records substituting `DAY_ORDER.indexOf(d)`
// for it, because ARCH-ENG-001 forbids an L3 module importing from the engine — and that move took
// its last call site. `days.ts` owns the ordering; this was the private copy B4m's note described.

// `dayGap` now has ONE owner in `./days` (§110 Am. 3). This local copy is retired.

// CoachingPrinciples §18 — accept both short ('mon') and full ('monday') forms.
// Wizard sends full names; API/test inputs may send short. The parser is the
// boundary; downstream code treats blocked as Set<Day>.
// Day normalisation lives in ./days so the foundation block (built client-side,
// outside validatePlan's reach) shares one implementation with the engine. Two
// correct-looking copies is how foundation weeks came to ignore blocked days
// entirely — see the note in days.ts.
export function blockedDays(input: GeneratorInput): Set<Day> {
  return normaliseDays(input.days_cannot_train)
}

// ─── Session constructors ──────────────────────────────────────────────────────


/** §1 Am.3 — the note on a quality session that became easy so the plan keeps its hard-easy balance. Founder approved 2026-10-19. */
export const INTENSITY_YIELD_NOTE = 'Easy today. Keeping this one easy holds the plan to the share of hard running it can absorb.'
/** …and the week's theme when that was its only hard session. Founder approved 2026-10-19. */
export const INTENSITY_YIELD_WEEK_THEME = 'All easy this week. The plan already has its share of hard running, so this one stays easy.'


/** §80 Amendment 2 — the runner's current race-fitness pace at a distance, from Daniels at this VDOT ("m:ss /km"). */
export function currentRacePaceStr(vdot: number, distKm: number): string {
  // Through the SAME formatter as the goal pace, not a second `/km` bake: both are the UNITS-PROSE-01 debt (a pace
  // written into prose at generation, where the reader's units are not in scope), and one owner keeps it one site.
  return kmPaceString(racePaceMinPerKm(vdot, distKm))
}

// ─── Injury adjustments ───────────────────────────────────────────────────────

/**
 * Does §2/§12's injury VOLUME cap govern this runner?
 *
 * SINGLE OWNER (D-08). `hasInjury(input, 'knee') || hasInjury(input, 'shin_splints')`
 * was written out FOUR times in this file — the volume curve's cap argument, the
 * §90 delivered levers, the long-run trim and the note. Four writers of one fact,
 * agreeing only by copy-paste, which is the DELOAD-OWNER-01 fault exactly.
 *
 * §12 names knee and shin-splint histories specifically: those are the tissues
 * whose binding constraint is ACUTE weekly load. Other histories (achilles, hip
 * flexor, back) are real but are not governed by this cap, and conflating them
 * would silently widen the cap's population.
 */
export function hasVolumeCappedInjury(input: GeneratorInput): boolean {
  // INJURY-GUARD-PREDICATE-01 — delegates to `lib/plan/injuryScope.ts`, the leaf
  // module `invariants.ts` can also import. The keyword list lives there so the
  // producer and the four checkers cannot hold different ideas of §12's scope;
  // one of them already did ('Shin splints' vs 'shin_splints').
  return hasVolumeCappedInjuryHistory(input.injury_history)
}

export function applyInjuryAdjustments(
  weeklyKm: number,
  input: GeneratorInput,
): { adjustedKm: number } {
  let km = weeklyKm

  // §12's weekly volume cap MOVED INTO buildVolumeSequence (2026-08-20).
  //
  // It used to be applied here, per week, against `volumes[i - 1]` — the raw
  // curve rather than the previous week's adjusted result. Two defects: the cap
  // never compounded (a capped week was followed by one measured against the
  // higher curve value, producing a 35% sawtooth that tripped §45), and
  // everything anchored on the curve — taper depth, deload step-down, long-run
  // share — worked from volumes the runner never saw.
  //
  // Applying it in the curve makes that one source of truth. It must NOT also
  // be applied here: doing both double-caps, and the second pass measures
  // against an already-capped previous week. That drove delivered volume ~20%
  // below the curve on the very weeks the first fix was meant to smooth.
  //
  // `prevWeeklyKm` WAS retained in the signature "for the non-volume rules
  // below"; those rules were dead and are now deleted, so the parameter went
  // with them rather than staying as an unused argument the next reader has to
  // account for.
  // ⚠️ THE QUALITY LOGIC THAT USED TO LIVE HERE WAS DEAD, AND IS DELETED
  // (§110 / §21, 2026-09-16). It computed an `allowQuality` that said:
  //   · Achilles  -> no quality work, any phase
  //   · Hip flexor -> no quality in base phase
  // and returned it alongside `adjustedKm`. **The single call site destructures
  // `{ adjustedKm }` only**, so neither rule has ever fired. (`maintenance.ts`
  // has its own `allowQuality`, computed locally from `injured` — unrelated.)
  //
  // Deleted rather than wired up, on both counts:
  //   · The Achilles rule is the one §110 just removed from `suppressQuality`
  //     as a defect against §21, which prescribes SUBSTITUTION ("progression
  //     runs or flat tempo at equivalent intensity"), not removal. Wiring it
  //     would silently re-impose the thing the board just struck down.
  //   · The hip-flexor rule is unreachable BY DESIGN: base phase carries no
  //     quality for anyone (§4/§5, `plannedQuality` starts at 0 and only build
  //     and peak raise it), so "no quality in base" can never subtract anything.
  //
  // Left in place it is a trap: it reads like a live safety rule, and the
  // obvious "fix" (destructure the second field) would re-break §21.
  return { adjustedKm: km }
}

export function calcGoalPace(distanceKm: number, targetTime: string): string | null {
  const mins = parseBenchmarkTime(targetTime)
  if (!Number.isFinite(mins) || mins <= 0) return null
  return kmPaceString(mins / distanceKm)
}

/** A pace written into generation-time prose ("m:ss /km"). The one site of the UNITS-PROSE-01 pace bake. */
export function kmPaceString(paceMinPerKm: number): string {
  return `${formatPace(paceMinPerKm)} /km`
}
