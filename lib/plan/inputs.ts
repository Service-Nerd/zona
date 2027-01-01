// FREE — infrastructure
// Input-side validation that runs BEFORE generation. The engine is not
// obligated to produce a plan when the inputs cannot support a coachable
// outcome. See CoachingPrinciples §44 (prep-time validation).
//
// Two-step UX: a `warn` result refuses generation unless the caller passes
// `acknowledged_prep_warning: true`. A `block` result refuses unconditionally.

import type { GeneratorInput } from '@/types/plan'
import { GENERATION_CONFIG, raceDistanceKey } from './generationConfig'
import { weeksBetweenLocal } from './length'
import { raceLabelFor } from './raceLabel'
import { benchmarkProblem, benchmarkVdot, BENCHMARK_VDOT_MAX, BENCHMARK_PROBLEM_COPY, type BenchmarkProblem } from './benchmarkCheck'

/**
 * §22 / GOAL-COHERENCE-01 (2026-09-16) — A TIME GOAL WITH NO TIME IS NOT A TIME
 * GOAL. Single owner, called by BOTH the producer (`generateRulePlan`) and the
 * checker (`validatePlan`).
 *
 * `goalPace` is null unless `target_time` is present, but **fourteen** call
 * sites (11 in `ruleEngine.ts`, 3 in `invariants.ts`) read
 * `goal === 'time_target'` as though a goal pace exists. With the goal set and
 * the time absent they disagree, and §22's checker demands a goal-pace rename
 * the engine has no goal pace to produce — measured, 3 error-severity
 * `INV-PLAN-RACE-SPECIFIC-EXPOSURE` violations on one plan, which THROW in dev
 * and test.
 *
 * ⚠️ IT LIVES HERE, NOT IN `ruleEngine`, AND THAT IS THE WHOLE POINT. Fixing it
 * only inside `generateRulePlan` left the PRODUCER seeing `finish` while every
 * external caller of `validatePlan` still passed the raw input saying
 * `time_target` — so the checker went on failing plans the producer had already
 * corrected. That is this repo's recorded producer/consumer split (D-16,
 * TIER-OWNER-01, §47's positions-vs-pairs): a predicate two sides must agree on
 * gets ONE owner, not a fix on one side.
 *
 * D-21 — a rule that cannot be satisfied is a defect in the rule. Here the rule
 * is fine and the INPUT is incoherent, so it is corrected at the boundary
 * rather than by teaching fourteen consumers to re-derive the same caveat.
 *
 * NOT REACHABLE FROM THE PRODUCT TODAY: `GeneratePlanScreen` blocks the target-
 * time step until a time is entered, and it is the only caller that creates
 * plans. This guards the next path that does, and any stored `generator_input`
 * that acquired the shape another way.
 */
/**
 * THE VALUES THE API ACCEPTS, for every enumerated `GeneratorInput` field.
 *
 * Exported (CONTRACT-INJURY-VALUES-01, 2026-09-25) so `docs/contracts/api/
 * generate-plan.md` can be CHECKED against it rather than hand-maintained
 * beside it. The contract had documented `injury_history` as a closed
 * snake_case union the wizard cannot produce, and had declared two live fields
 * "ignored"; a contract nothing reads is a contract that rots, and this table is
 * the only authority on the question it answers.
 *
 * ⚠️ `injury_history` is DELIBERATELY ABSENT. It is free-form: the engine
 * keyword-matches through `lib/plan/injuryScope.ts`, separator- and
 * case-insensitively, so there is no closed set to validate against. Adding one
 * here would reject the wizard's own strings.
 */
export const INPUT_ENUMS: Record<string, readonly string[]> = {
    goal:                    ['finish', 'time_target'],
    fitness_level:           ['beginner', 'intermediate', 'experienced'],
    user_declared_level:     ['beginner', 'intermediate', 'experienced'],
    fitness_intensity_level: ['beginner', 'intermediate', 'experienced'],
    max_hr_source:           ['observed', 'user_confirmed'],
    recent_quality_training: ['none', 'occasional', 'regular'],
    preferred_long_run_day:  ['sat', 'sun'],
    training_style:          ['predictable', 'variety', 'minimalist', 'structured'],
    hard_session_relationship: ['avoid', 'neutral', 'love', 'overdo'],
    motivation_type:         ['identity', 'achievement', 'health', 'social'],
    terrain:                 ['road', 'trail', 'mixed'],
    foundation_decision:     ['add', 'skip', 'start_now'],
  }

export function coherentGoal(input: GeneratorInput): GeneratorInput {
  return input.goal === 'time_target' && !input.target_time
    ? { ...input, goal: 'finish' }
    : input
}

export type PrepTimeStatus = 'ok' | 'warn' | 'block'

export interface PrepTimeResult {
  status: PrepTimeStatus
  message?: string
  alternatives?: string[]
  weeks_available: number
  weeks_required_ok: number
  weeks_required_block: number
  shifted_for_returning_runner: boolean
}

export interface DaysAvailableResult {
  status: PrepTimeStatus
  message?: string
  alternatives?: string[]
  days_available: number
  days_required_ok: number
  days_required_block: number
  shifted_for_returning_runner: boolean
}

/** GeneratorInput extension — `acknowledged_prep_warning` and
 *  `acknowledged_days_warning` are transient input fields consumed by
 *  validatePrepTime / validateDaysAvailable. Live in this module rather
 *  than shared types/plan.ts to keep the validator's UX-flow concept
 *  colocated.
 */
export interface PrepTimeAwareInput extends GeneratorInput {
  acknowledged_prep_warning?: boolean
  acknowledged_days_warning?: boolean
}

/** Throw when the engine should not produce a plan due to prep-time. The API
 *  route catches this and returns 422 with the structured `prep` payload. */
export class PrepTimeError extends Error {
  reason: 'block' | 'warn_unacknowledged'
  prep: PrepTimeResult
  constructor(reason: 'block' | 'warn_unacknowledged', prep: PrepTimeResult) {
    super(prep.message ?? 'Prep-time validation refused generation')
    this.name = 'PrepTimeError'
    this.reason = reason
    this.prep = prep
  }
}

/** Throw when the engine should not produce a plan due to days-availability.
 *  The API route catches this and returns 422 with the structured `days`
 *  payload. Mirrors PrepTimeError. */
export class DaysAvailableError extends Error {
  reason: 'block' | 'warn_unacknowledged'
  days: DaysAvailableResult
  constructor(reason: 'block' | 'warn_unacknowledged', days: DaysAvailableResult) {
    super(days.message ?? 'Days-availability validation refused generation')
    this.name = 'DaysAvailableError'
    this.reason = reason
    this.days = days
  }
}

function thresholdsKey(km: number): keyof typeof GENERATION_CONFIG.PREP_TIME_THRESHOLDS {
  // raceDistanceKey already covers 5K/10K/HM/MARATHON/50K/100K; mirror it.
  return raceDistanceKey(km)
}

/** Returning runner per §44 — three independent signals. Any one shifts
 *  thresholds up by PREP_TIME_RETURNING_RUNNER_SHIFT_WEEKS. */
function isReturningForPrepTime(input: GeneratorInput): boolean {
  if ((input as { returning_runner_allowance_active?: boolean }).returning_runner_allowance_active) return true
  if ((input as { fresh_return_active?: boolean }).fresh_return_active) return true
  if (input.weeks_at_current_volume !== undefined
      && input.weeks_at_current_volume < GENERATION_CONFIG.FRESH_RETURN_WEEKS_THRESHOLD) {
    return true
  }
  return false
}

function alternativesFor(
  distKey: keyof typeof GENERATION_CONFIG.PREP_TIME_THRESHOLDS,
  weeks: number,
  okThreshold: number,
  input: GeneratorInput,
): string[] {
  // 🎯 McMILLAN, BINDING (Coaching Board 2026-10-10, `PREP-ACK-WARN-OFFER-01`):
  // ORDER BY WHAT THE RUNNER CAN STILL CHANGE. Defer the race first; convert the
  // goal second; change the distance last.
  //
  // The old order led with "race a shorter distance" and put deferring LAST.
  // McMillan: *"the alternative I want surfaced first is defer the race. If his race
  // is fixed, he has already lost that option, and THEN the honest trade is the goal.
  // A man who has gone from 10 to 38 kilometres a week has not been casually
  // optimistic; handing him 'drop your time goal' first reads as the app not having
  // noticed."* Changing the distance is the largest concession and goes last.
  //
  // ⚠️ EM DASHES REMOVED from the two strings below. They are sentences the runner
  // READS, which the founder's 2026-09-11 call covers, and `noEmDashApp.test.ts`
  // could never see them: it guards `components/` and `app/dashboard/`, and this is
  // `lib/plan/`. A rule enforced on two directories is not enforced on the sentence.
  const alts: string[] = []
  alts.push(`Defer the race to one with at least ${okThreshold} weeks of prep.`)
  if (input.goal === 'time_target') {
    alts.push(`Switch goal to "finish". Finish goals are achievable on shorter timelines.`)
  }
  if (distKey === 'MARATHON' && weeks >= 8) {
    alts.push(`Race the half marathon at this event instead. ${weeks} weeks is adequate for an HM build.`)
  }
  if (distKey === 'HM' && weeks >= 6) {
    alts.push(`Race the 10K at this event instead.`)
  }
  if ((distKey === '50K' || distKey === '100K') && weeks >= 10) {
    alts.push(`Race the marathon distance at this event instead. ${weeks} weeks is closer to a marathon timeline.`)
  }
  return alts
}

/**
 * §44's BLOCK line for this runner, in weeks: the distance's threshold plus the returning-runner shift.
 * The single owner of that sum (NO-RUNNER-TURNED-AWAY-01): it was written out by hand in `validatePrepTime` and
 * `runwayNote`, and the staged race plan needs it a third time for its minimum race block (Q1).
 */
export function prepBlockWeeks(input: GeneratorInput): number {
  const shift = isReturningForPrepTime(input) ? GENERATION_CONFIG.PREP_TIME_RETURNING_RUNNER_SHIFT_WEEKS : 0
  return GENERATION_CONFIG.PREP_TIME_THRESHOLDS[thresholdsKey(input.race_distance_km)].block + shift
}

/** Pre-generation check. See CoachingPrinciples §44.
 *  `planStart` is the ISO date the plan would start (Monday after today by
 *  default). It must be passed in so the result is deterministic in tests. */
export function validatePrepTime(input: GeneratorInput, planStart: string): PrepTimeResult {
  const weeks = weeksBetweenLocal(planStart, input.race_date)
  const distKey = thresholdsKey(input.race_distance_km)
  const thresholds = GENERATION_CONFIG.PREP_TIME_THRESHOLDS[distKey]
  const isReturning = isReturningForPrepTime(input)
  const shift = isReturning ? GENERATION_CONFIG.PREP_TIME_RETURNING_RUNNER_SHIFT_WEEKS : 0
  const blockAt = prepBlockWeeks(input)
  const warnAt  = thresholds.warn  + shift

  if (weeks < blockAt) {
    return {
      status: 'block',
      // REFUSAL-COPY-02 — voiced. Was: "N weeks is not enough preparation for
      // a MARATHON. Minimum is X weeks." A refused runner is being told no; the
      // config key shouted back at them is the worst possible register for it.
      message: `${weeks} weeks isn't enough to build a ${raceLabelFor(distKey)} safely. It needs ${blockAt} weeks${shift ? " while you're coming back" : ''}.`,
      alternatives: alternativesFor(distKey, weeks, warnAt, input),
      weeks_available: weeks,
      weeks_required_ok: warnAt,
      weeks_required_block: blockAt,
      shifted_for_returning_runner: isReturning,
    }
  }

  // For finish goals, the warn zone is treated as ok.
  if (weeks < warnAt && input.goal === 'time_target') {
    return {
      status: 'warn',
      // ⚕️ SIMS, BINDING: name WHAT GETS COMPRESSED, not only what gets missed.
      // This said only *"the time may not be there on the day"* — a performance
      // statement. *"If the warning only talks about the finish time, it is written
      // for the male athlete who cares about the number."* A short block means less
      // absolute recovery between hard weeks at the SAME ratio, and for peri/post
      // menopausal runners that margin is already the thinner one.
      // 🩹 And it may NOT imply added injury risk: Willy's check confirms §2's ramp,
      // §3's cadence and §52's ceiling do not loosen for a short block, so it is as
      // safe per week and simply arrives lower.
      message: `${weeks} weeks is under the ${warnAt} weeks a time goal needs for a ${raceLabelFor(distKey)}. The plan will build at maintenance volume rather than a true build, so the hard weeks sit closer together with less room to absorb a bad one, and the time is the first thing that gives.`,
      alternatives: alternativesFor(distKey, weeks, warnAt, input),
      weeks_available: weeks,
      weeks_required_ok: warnAt,
      weeks_required_block: blockAt,
      shifted_for_returning_runner: isReturning,
    }
  }

  return {
    status: 'ok',
    weeks_available: weeks,
    weeks_required_ok: warnAt,
    weeks_required_block: blockAt,
    shifted_for_returning_runner: isReturning,
  }
}

/** Convenience: applies the validator and either returns the result for `ok`
 *  or `warn`-acknowledged, or throws PrepTimeError. Used at the top of
 *  generateRulePlan(). */
export function enforcePrepTime(input: PrepTimeAwareInput, planStart: string): PrepTimeResult {
  const prep = validatePrepTime(input, planStart)
  if (prep.status === 'block') {
    throw new PrepTimeError('block', prep)
  }
  if (prep.status === 'warn' && !input.acknowledged_prep_warning) {
    throw new PrepTimeError('warn_unacknowledged', prep)
  }
  return prep
}

// ─── Days-availability gate ───────────────────────────────────────────────────
// CoachingPrinciples §52 (low-day extension). Refuses inputs where the
// minimum days/wk for the chosen race distance cannot support a coachable
// plan — long-distance training (marathon and ultras) cannot be built on
// 2 days/wk without producing structurally lopsided weeks.
//
// Returning runners shift the block threshold up by one day, mirroring
// PREP_TIME's returning-runner shift.

function daysAlternativesFor(
  distKey: keyof typeof GENERATION_CONFIG.DAYS_AVAILABILITY_THRESHOLDS,
  daysAvailable: number,
  okThreshold: number,
  input: GeneratorInput,
): string[] {
  const alts: string[] = []
  const shortcuts: Record<typeof distKey, string | null> = {
    'MARATHON': 'half marathon',
    '50K':      'marathon',
    '100K':     'marathon',
    'HM':       '10K',
    '10K':      null,
    '5K':       null,
  }
  alts.push(`Increase your training days from ${daysAvailable} to ${okThreshold} per week.`)
  const shorter = shortcuts[distKey]
  if (shorter) {
    // Em dash removed: a sentence the runner reads (founder, 2026-09-11), and
    // `noEmDashApp.test.ts` cannot see `lib/plan/`.
    alts.push(`Race the ${shorter} at this event instead. It's trainable on ${daysAvailable} day${daysAvailable === 1 ? '' : 's'}/wk.`)
  }
  if (input.goal === 'time_target') {
    alts.push(`Switch goal to "finish". Finish goals tolerate lower training frequencies.`)
  }
  return alts
}

/**
 * REFUSAL-COPY-02 — "you have N weeks", but only when it is TRUE that the
 * weeks are not also the problem.
 *
 * `planStart` is optional because the days gate is conceptually independent of
 * the date: a caller that has no plan start still gets a correct refusal, just
 * without the reassurance. It is NOT optional in practice — `ruleEngine` passes
 * it — and a silent `''` would read as "no runway" rather than "unknown", which
 * is the `?? ''` class this repo has paid for four times.
 */
function runwayNote(
  input: GeneratorInput,
  planStart: string | undefined,
  distKey: keyof typeof GENERATION_CONFIG.PREP_TIME_THRESHOLDS,
): string {
  if (!planStart || !input.race_date) return ''
  const weeks = weeksBetweenLocal(planStart, input.race_date)
  const prepBlockAt = prepBlockWeeks(input)
  // Short on weeks AND short on days: say nothing about time. §44 refuses this
  // input on the next attempt and the runner would be told twice, once wrongly.
  if (weeks < prepBlockAt) return ''
  return ` You've got ${weeks} weeks before race day, so the runway is fine; it's the days.`
}

/** Pre-generation check. See CoachingPrinciples §52 (low-day extension). */
export function validateDaysAvailable(input: GeneratorInput, planStart?: string): DaysAvailableResult {
  const days = input.days_available
  const distKey = thresholdsKey(input.race_distance_km)
  const thresholds = GENERATION_CONFIG.DAYS_AVAILABILITY_THRESHOLDS[distKey]
  const isReturning = isReturningForPrepTime(input)
  const shift = isReturning ? GENERATION_CONFIG.DAYS_AVAILABILITY_RETURNING_RUNNER_SHIFT : 0
  const blockAt = thresholds.block + shift
  const warnAt  = thresholds.warn  + shift
  const okAt    = thresholds.ok    + shift

  if (days < blockAt) {
    return {
      status: 'block',
      // REFUSAL-COPY-02 — voiced, and it now says the ONE reassuring thing we
      // know and the refusal screen forgot: how much runway there is. Only when
      // the runway is genuinely adequate — asserting "time isn't the problem"
      // to someone who is also short on weeks is a claim the data does not
      // support, and §44 would refuse them on the next attempt anyway.
      message: `${days} day${days === 1 ? '' : 's'} a week won't build a ${raceLabelFor(distKey)}. It needs ${blockAt}${shift ? " while you're coming back" : ''}, and ${okAt} works better.${runwayNote(input, planStart, distKey)}`,
      alternatives: daysAlternativesFor(distKey, days, okAt, input),
      days_available: days,
      days_required_ok: okAt,
      days_required_block: blockAt,
      shifted_for_returning_runner: isReturning,
    }
  }

  // For finish goals, the warn zone is treated as ok — finish-goal training
  // tolerates lower frequencies (matches the PREP_TIME pattern).
  if (days < okAt && input.goal === 'time_target') {
    return {
      status: 'warn',
      // ⚕️ SIMS, BINDING — the §52 twin of the same condition. Said only *"expect to
      // finish rather than hit the time"*. Fewer days means each run carries more and
      // the week holds less slack, which is what the runner actually feels.
      message: `${days} day${days === 1 ? '' : 's'} a week is under the ${okAt} days a time goal needs for a ${raceLabelFor(distKey)}. The plan will build at maintenance volume, so each run has to carry more and one missed session costs more than it would on more days.`,
      alternatives: daysAlternativesFor(distKey, days, okAt, input),
      days_available: days,
      days_required_ok: okAt,
      days_required_block: blockAt,
      shifted_for_returning_runner: isReturning,
    }
  }

  return {
    status: 'ok',
    days_available: days,
    days_required_ok: okAt,
    days_required_block: blockAt,
    shifted_for_returning_runner: isReturning,
  }
}

/** Convenience wrapper — applies the validator and throws DaysAvailableError
 *  on block / warn-unacknowledged. Used at the top of generateRulePlan(). */
export function enforceDaysAvailable(input: PrepTimeAwareInput, planStart?: string): DaysAvailableResult {
  const days = validateDaysAvailable(input, planStart)
  if (days.status === 'block') {
    throw new DaysAvailableError('block', days)
  }
  if (days.status === 'warn' && !input.acknowledged_days_warning) {
    throw new DaysAvailableError('warn_unacknowledged', days)
  }
  return days
}

// ─── L-01: critical input field validation (CoachingPrinciples §55) ──────────
//
// Reject empty / out-of-physiological-range values for fields the engine
// cannot fall back on. Distinct from L-03 (HR data fallbacks): L-01 rejects
// nonsense values (resting_hr: 0, max_hr: 50, age: 0); L-03 fills gaps for
// MISSING values. A resting_hr: 0 is treated as invalid (rejected here),
// not as missing (which L-03 would handle).

export interface InputFieldRange {
  min: number
  max: number
}

/**
 * A PRESENT but invalid enum value. Separate from InputFieldError because that
 * one carries a numeric range and this one carries an allowed set — and the
 * remedy the runner needs differs ("that number is out of range" vs "that is
 * not one of the options").
 */
export class InputEnumError extends Error {
  field: string
  value: unknown
  allowed: readonly string[]
  constructor(field: string, value: unknown, allowed: readonly string[]) {
    // UX-BEGINNER-01 — same treatment as InputFieldError. This class shipped on
    // 2026-09-11 leaking the field name in exactly the way that item was raised
    // about; fixed the same day rather than left as a matching defect.
    //
    // A runner cannot produce this from the wizard (every control emits a valid
    // value), so it means a stale draft, an old client or a hand-built request.
    // "Something we sent was out of date" is the true and useful thing to say —
    // the structured `field` + `allowed` still ride on the error for the client
    // and the logs.
    super(
      `We could not read one of your answers, so the plan was not built. ` +
      `This usually means the app needs a refresh. Try again, and if it keeps ` +
      `happening it is ours to fix, not yours.`,
    )
    this.name = 'InputEnumError'
    this.field = field
    this.value = value
    this.allowed = allowed
  }
}

/**
 * What the runner is told when a field is refused.
 *
 * UX-BEGINNER-01 (2026-09-11). `InputFieldError` used to say:
 *   "Invalid input: longest_recent_run_km=0 (acceptable range: 1–300).
 *    Empty or out-of-range physiological inputs are rejected."
 * A first-time charity runner set the slider to the honest answer and got a
 * database column name back. It was also the ONLY input refusal speaking that
 * way — `PrepTimeError` and `DaysAvailableError` have always said things like
 * "12 weeks is not enough preparation for a MARATHON. Minimum is 16 weeks."
 * This is that same voice, for the fields that never had one.
 *
 * The STRUCTURED data is unchanged (`field`, `value`, `range` still ride on the
 * error and `/api/generate-plan` still returns them) so the client can keep
 * highlighting the offending input. Only the prose changed.
 */
const FIELD_COPY: Record<string, (value: number, range: InputFieldRange) => string> = {
  age: (_v, r) =>
    `We need your age to work out your heart-rate zones. It has to be between ${r.min} and ${r.max}.`,
  resting_hr: (_v, r) =>
    `That resting heart rate does not look right. A real one sits between ${r.min} and ${r.max} bpm, or leave it blank and we will estimate.`,
  max_hr: (_v, r) =>
    `That maximum heart rate does not look right. A real one sits between ${r.min} and ${r.max} bpm, or leave it blank and we will estimate from your age.`,
  // Zero is accepted, so §55 fires these only on a negative or missing value. An off-ruler value from
  // `volumeOffRuler` carries its own message (OFF_RULER_COPY), because it WAS readable —
  // broken input rather than an answer.
  current_weekly_km: () =>
    `We could not read how far you run in a week. Put in roughly what you cover now, and zero is fine if you are starting from scratch.`,
  longest_recent_run_km: () =>
    `We could not read your longest recent run. Put in the furthest you have gone in the last six weeks, and zero is fine if you have not run.`,
  // BENCHMARK-IMPOSSIBLE-01 — the same sentence the field shows before submit.
  benchmark_time:        () => BENCHMARK_PROBLEM_COPY.too_fast_race,
  benchmark_tt_distance: () => BENCHMARK_PROBLEM_COPY.too_fast_tt,
  benchmark_date:        () => BENCHMARK_PROBLEM_COPY.date_in_future,
}

/** Which field a benchmark problem is reported against. */
const BENCHMARK_PROBLEM_FIELD: Record<BenchmarkProblem, string> = {
  too_fast_race:  'benchmark_time',
  too_fast_tt:    'benchmark_tt_distance',
  date_in_future: 'benchmark_date',
}

/**
 * BENCHMARK-IMPOSSIBLE-01 (§55, Coaching Board 2026-10-16) — throws when a benchmark is
 * not humanly possible or is dated in the future. ONE owner, called by
 * `validateInputFields` (plan generation) and by `/api/recalibrate-zones` (every
 * recalibration), so no route can price a plan off an impossible benchmark.
 */
export function assertPlausibleBenchmark(
  b: Parameters<typeof benchmarkProblem>[0],
  today: Date = new Date(),
): void {
  const problem = benchmarkProblem(b, today)
  if (!problem) return
  const field = BENCHMARK_PROBLEM_FIELD[problem]
  const value = problem === 'date_in_future' ? NaN : Math.round((benchmarkVdot(b) ?? NaN) * 10) / 10
  throw new InputFieldError(field, value, { min: 0, max: BENCHMARK_VDOT_MAX })
}

/** Falls back to plain language rather than the field name, always. */
function fieldMessage(field: string, value: number, range: InputFieldRange): string {
  const copy = FIELD_COPY[field]
  if (copy) return copy(value, range)
  return `One of your answers was outside what we can use (it needs to be between ${range.min} and ${range.max}).`
}

export class InputFieldError extends Error {
  field: string
  value: number
  range: InputFieldRange
  constructor(field: string, value: number, range: InputFieldRange) {
    super(fieldMessage(field, value, range))
    this.name = 'InputFieldError'
    this.field = field
    this.value = value
    this.range = range
  }
}

/** §55's physiological ranges. Exported (ADR027-B2-PROFILE) so L1's validity bounds read
 *  these rather than holding a second copy; `validateInputFields` is still the only thing
 *  that REFUSES on them. */
export const INPUT_FIELD_RANGES = {
  age:        { min: 13,  max: 90  },
  resting_hr: { min: 30,  max: 100 },
  max_hr:     { min: 120, max: 220 },
} as const satisfies Record<string, InputFieldRange>

/** Is `v` a stop on a ruler running `min`..`max` in steps of `step`? */
export const isOnRuler = (v: unknown, min: number, max: number, step: number): boolean =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max && Number.isInteger((v - min) / step)

/**
 * API-WEEKLY-KM-UNBOUNDED-01 (2026-12-18) — the wizard's two volume rulers as the route's input contract.
 *
 * `/api/generate-plan` accepted any non-negative volume while only the wizard's ruler kept values on the grid, so
 * a non-app client could reach states every board sitting measured as unreachable (the §57 floor crossing at
 * 0 < cw < 1.36; `cw` 2, 6 and 8). This refuses a CLIENT-declared volume that is not a stop on
 * `GENERATION_CONFIG.WIZARD_VOLUME_RULER`. It is not called from the engine, and must not be: the checkpoint and
 * its producers build from MEASURED volumes (3.1 km is a real answer there), which is why `validateInputFields`
 * cannot hold it. The route skips it for exactly those two cases. Returns the error rather than throwing so the
 * route answers it with the same 422 body an `InputFieldError` from the engine gets.
 */
/** An off-ruler volume was readable and in range, so "we could not read it" would be false. Same voice as
 *  `InputEnumError`: the wizard cannot send this, so it means a stale client or a hand-built request. */
const OFF_RULER_COPY =
  `One of your distances is not a value the app offers, so the plan was not built. This usually means the app ` +
  `needs a refresh. Try again, and if it keeps happening it is ours to fix, not yours.`

export function volumeOffRuler(
  input: Pick<GeneratorInput, 'current_weekly_km' | 'longest_recent_run_km'>,
): InputFieldError | null {
  const R = GENERATION_CONFIG.WIZARD_VOLUME_RULER
  const off = (field: string, v: unknown, min: number, max: number) => {
    const e = new InputFieldError(field, Number(v), { min, max })
    e.message = OFF_RULER_COPY
    return e
  }
  if (!isOnRuler(input.current_weekly_km, R.WEEKLY_KM_MIN, R.WEEKLY_KM_MAX, R.WEEKLY_KM_STEP)) {
    return off('current_weekly_km', input.current_weekly_km, R.WEEKLY_KM_MIN, R.WEEKLY_KM_MAX)
  }
  if (!isOnRuler(input.longest_recent_run_km, R.LONGEST_RUN_KM_MIN, R.LONGEST_RUN_KM_MAX, R.LONGEST_RUN_KM_STEP)) {
    return off('longest_recent_run_km', input.longest_recent_run_km, R.LONGEST_RUN_KM_MIN, R.LONGEST_RUN_KM_MAX)
  }
  return null
}

/** Validates the small set of inputs the engine cannot fall back on if they
 *  are nonsense values. Throws InputFieldError on the first violation. */
export function validateInputFields(input: GeneratorInput): void {
  const ranges: Record<string, InputFieldRange> = INPUT_FIELD_RANGES

  // VOLUME FIELDS ARE REQUIRED, and were never validated (added 2026-08-20).
  //
  // `current_weekly_km` and `longest_recent_run_km` are non-optional on
  // GeneratorInput, but nothing checked them. A request missing
  // `current_weekly_km` produced NaN weekly volumes, which propagated silently
  // until validatePlan compared against NaN, found nothing, and died with
  // "Cannot read properties of undefined" — so the API route returned a 500
  // with no indication of which field was missing.
  //
  // Rejecting here turns an opaque crash into a named field error, which is the
  // whole point of this function (D-04: failure is data).
  // UX-BEGINNER-01 (2026-09-11) — ZERO IS A REAL ANSWER, FOR BOTH.
  //
  // The `<= 0` here was written to catch a MISSING value (its own comment says
  // so: an absent `current_weekly_km` produced NaN weekly volumes and a 500
  // naming no field). It caught a legitimate zero with it, and refused the
  // product's newest users in schema language.
  //
  // BOTH ZEROS ARE SAFE, and it took two goes to establish that. A first pass
  // concluded `current_weekly_km: 0` produced an empty week 1 and had to stay
  // refused. That was a measurement error: it summed `distance_km`, and a
  // beginner's plan is DURATION-ANCHORED — sessions carry `duration_mins` with
  // `distance_km` null, because without pace data the engine prescribes time.
  // Reading the engine's own `Week.weekly_km` instead:
  //
  //   current_weekly_km: 0, longest_recent_run_km: 0, beginner
  //     10K  → week 1 = 13km over 3 sessions, peak 18, profile BUILD, 0 errors
  //     HM   → week 1 = 14km over 3 sessions, peak 27, profile BUILD, 0 errors
  //     M    → week 1 = 18km over 4 sessions, peak 42, 0 errors
  //
  // The engine applies a beginner floor, so a 0 and a 1 produce the same plan.
  // Accepting zero therefore changes no prescription — it only stops us refusing
  // the honest answer.
  //
  // NEGATIVE and MISSING are still refused: those are broken input, not an
  // answer. `Number.isFinite` keeps NaN out, which is the case this block has
  // always existed for.
  //
  // 🔎 SEPARATE QUESTION, NOT A BLOCKER: whether ~13km across 3 sessions is the
  // right WEEK 1 for someone who has never run is a beginner-floor question for
  // the Coaching Board. It is not new and not caused by this change — the same
  // plan is produced at `current_weekly_km: 1` today. Filed, not fixed here.
  // RACE-DIST-UNVALIDATED-01 — the bounds of a race this engine will build for.
  // Structural, not a coaching knob (INV-CFG-001's exemption): 1 km is below any
  // real road race and `raceDistanceKey`'s top bucket is '100K', so a figure
  // beyond 300 km is a typo, not an ultra we support.
  const RACE_DISTANCE_MIN_KM = 1
  const RACE_DISTANCE_MAX_KM = 300

  const MISSING_OR_NEGATIVE = (v: unknown) =>
    typeof v !== 'number' || !Number.isFinite(v) || v < 0

  if (MISSING_OR_NEGATIVE(input.longest_recent_run_km)) {
    throw new InputFieldError('longest_recent_run_km', Number(input.longest_recent_run_km), { min: 0, max: 300 })
  }
  if (MISSING_OR_NEGATIVE(input.current_weekly_km)) {
    throw new InputFieldError('current_weekly_km', Number(input.current_weekly_km), { min: 0, max: 300 })
  }

  // RACE-DIST-UNVALIDATED-01 (2026-09-19) — THE MOST FUNDAMENTAL INPUT HAD NO
  // GUARD AT ALL, AND IT FAILS SILENTLY INTO AN ULTRA.
  //
  // `raceDistanceKey` is a descending ladder of `<=` comparisons with no lower
  // bound and no NaN arm. EVERY comparison against a non-number is false, so it
  // falls through to the last line and returns '100K'. Measured:
  //
  //   undefined -> '100K'      NaN   -> '100K'      'abc' -> '100K'
  //   0         -> '5K'        -5    -> '5K'
  //
  // A request missing this field therefore does not fail. It generates a
  // 26-week HUNDRED-KILOMETRE ULTRA plan, and the runner is shown a race day
  // reading `"Race day — undefined km"` with the coach note `"Start slower than
  // feels right. First NaN km at Zone 2."` Nothing upstream stops it: the
  // route's only distance check is `canGenerateDistance`, which asks whether the
  // TIER may have this distance and answers "yes, 100K is a paid distance and
  // this is a paid user" — a permission question, never a validity one.
  //
  // ⚠️ IT IS ALSO INVISIBLE IN PRODUCTION BY DESIGN. `validatePlan` does catch
  // it (`INV-PLAN-LONG-RUN-HAS-AN-AXIS`, because the race session ends up with
  // no axis), but `enforceViolations` only THROWS under development/test — in
  // production it logs to console.error and returns the plan anyway. So the
  // one mechanism that noticed was the one switched off where it mattered.
  //
  // Found while writing the SAVE-VALIDATE-01 fixture, which invented a
  // `race_distance` field that does not exist. That is the third fixture-enum
  // slip of the day and the lesson holds — but here the wrong fixture was the
  // instrument: the engine accepted the omission and built a plan from it.
  //
  // Guarded HERE because `validateInputFields` is already the single owner of
  // "is this input nonsense" (§55, D-04: failure is data) and already guards the
  // two volume fields this way. A second copy at the route would be the
  // producer/checker split this repo has paid for repeatedly.
  //
  // Exempt from the Coaching Board: this changes no prescription. It converts a
  // silent wrong plan into the designed refusal §55 already calls for.
  if (
    typeof input.race_distance_km !== 'number'
    || !Number.isFinite(input.race_distance_km)
    || input.race_distance_km < RACE_DISTANCE_MIN_KM
    || input.race_distance_km > RACE_DISTANCE_MAX_KM
  ) {
    throw new InputFieldError('race_distance_km', Number(input.race_distance_km), {
      min: RACE_DISTANCE_MIN_KM, max: RACE_DISTANCE_MAX_KM,
    })
  }

  // BENCHMARK-IMPOSSIBLE-01 (2026-10-16) — a benchmark faster than any human, or dated
  // in the future, is refused rather than priced. See `assertPlausibleBenchmark`.
  if (input.benchmark) assertPlausibleBenchmark(input.benchmark)

  // ENUM FIELDS WERE NEVER VALIDATED (added 2026-09-11) — the same class this
  // function already records for the volume fields, one type away.
  //
  // `fitness_level: 'advanced'` is not a value. It is not in the union, so
  // TypeScript rejects it at a typed call site — but the API route parses JSON,
  // and a plausible-looking string sails through. It then indexes a config table
  // that has no such key, and the engine dies with "Cannot read properties of
  // undefined (reading 'minPerKmQuality')" deep inside `buildFallbackPace`. The
  // route returns a 500 naming nothing. That is verbatim the failure the
  // volume-field block above was added to stop.
  //
  // WORSE, AND THE REASON THIS IS NOT COSMETIC: most of these fields fail
  // SILENTLY rather than loudly. A bad `recent_quality_training` or
  // `hard_session_relationship` does not crash — it misses every comparison and
  // falls to a default, so the runner gets a real plan built from an input the
  // engine quietly discarded. Found while measuring something else: two
  // measurement grids in scripts/ had been passing 'occasionally' and
  // 'regularly', neither of which exists, and every plan generated cleanly.
  //
  // §55's own words: "reject nonsense values". D-04: failure is data.
  const enums = INPUT_ENUMS
  for (const [field, allowed] of Object.entries(enums)) {
    const value = (input as unknown as Record<string, unknown>)[field]
    // Absent is valid for every one of these — the engine has a documented
    // behaviour for "not supplied" (§79 runs its own assessment when
    // `fitness_level` is absent, for instance). Only a PRESENT-and-wrong value
    // is an error.
    if (value === undefined || value === null || value === '') continue
    if (typeof value !== 'string' || !allowed.includes(value)) {
      throw new InputEnumError(field, value, allowed)
    }
  }

  // INJURY-RECENCY-01 — it LOOSENS a long-run limit, so an unknown injury or answer is refused, never ignored.
  if (input.injury_recency !== undefined && input.injury_recency !== null) {
    const r: unknown = input.injury_recency
    const entries: [string, unknown][] = typeof r === 'object' && !Array.isArray(r) ? Object.entries(r as object) : [['injury_recency', r]]
    for (const [key, value] of entries) {
      if (!(key in GENERATION_CONFIG.INJURY_LIMITS_LIFTED_AFTER_A_YEAR)) {
        throw new InputEnumError('injury_recency', key, Object.keys(GENERATION_CONFIG.INJURY_LIMITS_LIFTED_AFTER_A_YEAR))
      }
      if (value !== 'within_year' && value !== 'over_a_year') throw new InputEnumError(`injury_recency.${key}`, value, ['within_year', 'over_a_year'])
    }
  }

  // 🔴 AGE IS NO LONGER REQUIRED, AND IT NEVER REALLY WAS (MAXHR-AGE-ABSENT-01, Coaching Board
  // 2026-11-17). This comment said *"age is always required"* and the throw enforced it — but
  // the only producer of `input.age` was `GeneratePlanScreen`, which satisfied it with a
  // hardcoded `: 30` whenever the runner skipped the optional birth-year step. **A required
  // field that one caller always fills by fabrication is an optional field with a lie in front
  // of it**, and the lie was load-bearing: §50's asymmetry and §3's masters cadence both read it.
  //
  // ⚠️ ABSENT IS NOW VALID; NONSENSE STILL IS NOT. §55's job is rejecting the impossible, and a
  // present age out of range is still impossible. 🔑 The difference matters because §50's own
  // founding case (2026-04-28) is `resting_hr: 0` passing validation — a value that was present
  // and absurd. An absent age is neither.
  const age = input.age
  if (age !== undefined && age !== null) {
    if (typeof age !== 'number' || !Number.isFinite(age)) {
      throw new InputFieldError('age', Number(age), ranges.age)
    }
    if (age < ranges.age.min || age > ranges.age.max) {
      throw new InputFieldError('age', age, ranges.age)
    }
  }

  // resting_hr and max_hr are optional. Only validate if provided. A value of
  // exactly 0 is treated as "not provided" by the existing engine
  // (`input.resting_hr && input.resting_hr > 0`) — L-01 rejects 0 as invalid
  // explicitly so the user knows their data was rejected, not silently dropped.
  if (input.resting_hr !== undefined && input.resting_hr !== null) {
    if (!Number.isFinite(input.resting_hr) || input.resting_hr === 0) {
      throw new InputFieldError('resting_hr', input.resting_hr, ranges.resting_hr)
    }
    if (input.resting_hr < ranges.resting_hr.min || input.resting_hr > ranges.resting_hr.max) {
      throw new InputFieldError('resting_hr', input.resting_hr, ranges.resting_hr)
    }
  }
  if (input.max_hr !== undefined && input.max_hr !== null) {
    if (!Number.isFinite(input.max_hr) || input.max_hr === 0) {
      throw new InputFieldError('max_hr', input.max_hr, ranges.max_hr)
    }
    if (input.max_hr < ranges.max_hr.min || input.max_hr > ranges.max_hr.max) {
      throw new InputFieldError('max_hr', input.max_hr, ranges.max_hr)
    }
  }

  // UX-WIZARD-01 — per-weekday budgets (optional). Keys must be weekdays; each
  // value a plausible session minute count. Same range as max_weekday_mins
  // (they are the same quantity, one per day), so a nonsense entry is rejected
  // at the boundary rather than silently distorting placement downstream.
  if (input.day_budgets !== undefined && input.day_budgets !== null) {
    const WEEKDAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri']
    const r = ranges.max_weekday_mins ?? { min: 10, max: 240 }
    for (const [day, mins] of Object.entries(input.day_budgets)) {
      // A non-weekday key is an out-of-date/hand-built request, not a runner
      // mistake — same class as an unknown enum value (weekends carry the long
      // run, not a weekday cap).
      if (!WEEKDAY_KEYS.includes(day)) {
        throw new InputEnumError('day_budgets', day, WEEKDAY_KEYS)
      }
      if (mins == null) continue
      if (!Number.isFinite(mins) || (mins as number) < r.min || (mins as number) > r.max) {
        throw new InputFieldError('day_budgets', mins as number, r)
      }
    }
  }
}
