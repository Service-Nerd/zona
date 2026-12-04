// ADR-027 B4 (`ADR027-B4W-PACE-LEVEL`, 2026-12-04): THE RUNNER'S PACE AND LEVEL, moved out of `ruleEngine.ts`
// unchanged. The returning-runner and injury predicates, §80's race-fitness pace and the goal-pace string. VDOT, §79's
// levels and the fallback pace guide went to `lib/plan/runnerPace.ts` after code review, because L1 reads them too. `ruleEngine.ts` re-exports the public
// names so its importers are unchanged. A pure move; `verify:parity` is the proof. ARCH-ENG-001: imports nothing
// from `ruleEngine.ts`.
import type { GeneratorInput } from '@/types/plan'
import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import { hasVolumeCappedInjuryHistory } from '@/lib/plan/injuryScope'
import { normaliseDays } from '@/lib/plan/days'
import { formatPace } from '@/lib/plan/paceBands'
import { racePaceMinPerKm } from '@/lib/plan/aerobicEstimate'
import { parseBenchmarkTime } from '@/lib/plan/vdot'
import type { Day } from '@/lib/plan/days'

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
