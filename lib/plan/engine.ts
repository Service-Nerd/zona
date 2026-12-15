// ENGINE-ENTRY-01 — the coaching engine's single entry point.
//
// 🎯 WHY THIS EXISTS. The founder intends to lift the engine out and host it
// centrally. Parts 1 and 3 of that are done: `ENGINE-PURITY-GATE-01` proved and
// now enforces that `lib/plan` and `lib/coaching` import no Next, no React, no
// app and no Supabase, and `docs/contracts/engine.md` wrote the interface down.
//
// 🔴 THE FINDING THAT MADE THIS NECESSARY: the ROUTE was the orchestrator, not the
// engine. `app/api/generate-plan/route.ts` imported **eighteen** engine modules and
// sequenced them itself, so extracting the engine would have made all eighteen
// public API surface — the sequencing lived on the caller's side.
//
// ⚠️ WHAT THIS DELIBERATELY DOES NOT TAKE, and the reasons are not stylistic:
//
//   - **auth and tier resolution** (ADR-003: the route is the auth boundary;
//     `lib/trial.ts → resolveTier` is the single owner). A hosted engine takes
//     `tier` from an authenticated caller and never looks a user up.
//   - **the distance paywall** (`canGenerateDistance`). It returns 403, not 422,
//     and emits its own `plan_distance_gate_blocked`. It is a COMMERCIAL gate: a
//     second consumer of a hosted engine would not apply Zonna's price list.
//   - **the AI layer** — `enrich` and `freeIntro` both call Anthropic. ADR-006
//     makes enrichment a silent, optional pass, and `docs/contracts/engine.md`
//     already assigns it to the caller.
//   - **persistence and telemetry** — the `waitUntil` chain, every
//     `recordOpsEvent`, the `plans` writes. `ENGINE-PURITY-GATE-01` exists to keep
//     them out.
//
// 🔑 SO THE HONEST COUNT IS 18 → 7, NOT 18 → 1. The item's acceptance criterion
// said one, and one contradicts the item's own constraints: five of the eighteen
// are the AI and persistence modules above, and `invariants` is split (its
// `enforceViolations` is synchronous and lives here; `validatePlan` was retired
// from every production path by ADR-027 B8, which judges through the gate). Re-measured at pickup, symbol by symbol, rather than
// taken from the item.
//
// 🔴 A DESIGNED REFUSAL IS RETURNED FROM HERE, NOT THROWN. `generateRulePlan`
// throws it — that is the engine WORKING (§44, §52, §111, §113) — and the naive
// HTTP mapping of "threw" is 500. This function catches the four, maps each to the
// 422 the client already renders, and hands back the telemetry payload for the
// caller to record. A genuine fault is **re-thrown untouched** so the route's own
// 500 path still owns it. `docs/contracts/engine.md` § Output is the authority.
//
// ⚠️ NO `next/` IMPORTS, SO NO `NextResponse`. A refusal comes back as a plain
// `{ status, body }` and the route wraps it. That is what makes the refusal mapping
// testable for the first time: it used to be gated by GREPPING THE ROUTE'S SOURCE,
// because the logic was welded to a handler that needs auth and Supabase to run.

import type { RunnerFacts } from '@/lib/engine/contracts/facts'
import { generateRulePlan, type Tier } from './ruleEngine'
import { composePlanWithFoundation, type ComposePlanWithFoundationResult } from './foundationCompose'
import { enforceViolations, type Violation } from './invariants'
import { gateViolations } from '@/lib/engine/gate'
import { nextMonday, formatDate } from './length'
import { PrepTimeError, DaysAvailableError, InputFieldError } from './inputs'
import { isDesignedRefusal } from './designedRefusal'
import { BaseVolumeError } from './baseVolume'
import { assessOnRamp, onRampEnabled, budgetCannotClimb, BudgetCannotClimbError } from './baseBuildOnRamp'
import { generateStagedRacePlan, stagedRaceOf, observedCheckpointKm, observedLongestRunKm, checkpointRaceInput, probeCheckpointInput, extendedStagedPlan, runWalkFinishInput, halfSameDayInput, stagingDoorKm, longestSessionKm, raceBlockVerdict, addWeeksIso, type CheckpointOption, type CheckpointChoice } from './stagedRacePlan'
import { notPassedHeading, notPassedWhy, NO_RUNS_HEADING, CHOOSE_HEADING } from './checkpointCopy'
import { isBaseBuildPlan } from './validateStoredPlan'
import type { WeeklyLoad } from '@/lib/coaching/weeklyActualLoad'
import { volumeCappedRampOf } from './baseBuildValidate'
import { generateGetRunningPlan, getRunningApplies } from './getRunningPlan'
import { baseBuildOfferLine, baseBuildOfferTitle, baseBuildOfferWhy } from './baseBuildCopy'
import { LongRunReadinessError } from './longRunReadiness'
import { formatDistance, type DistanceUnits } from '@/lib/format'
import { buildRunnerProfile, factsFromInput } from '@/lib/engine/profile/buildRunnerProfile'
import type { RunnerProfile } from '@/lib/engine/contracts/profile'
import type { GeneratorInput, Plan } from '@/types/plan'

/** Re-exported for the checkpoint: the route decides whether to read the activity log from it. */
export { isBaseBuildPlan } from './validateStoredPlan'

/**
 * NO-RUNNER-TURNED-AWAY-01 (§116 Am. 9, Q2) — THE BASE-BUILD CHECKPOINT, as an engine decision.
 *
 * The route reads the stored plan and the activity log (both IO, both the caller's under ADR-003) and hands them in;
 * everything else is here, behind the one door `ENGINE-ENTRY-01` built. The observed figure REPLACES whatever volume
 * the request carried, so a client cannot state its own checkpoint, and §111 then decides in `runEngine` as for any
 * other input.
 */
export type { CheckpointChoice } from './stagedRacePlan'

export type CheckpointOutcome =
  /** The race block is built from this input, through `runEngine`, like any other race plan. */
  | { ok: true; input: GeneratorInput; telemetry: EngineTelemetry }
  /** `extend`: more base building, already generated (a staged plan is its own plan object, like `base_build`). */
  | { ok: true; plan: Plan; telemetry: EngineTelemetry }
  | { ok: false; status: 409 | 422; body: Record<string, unknown>; telemetry: EngineTelemetry | null }

/**
 * @param planStart the Monday any plan built here starts, the one `runEngine` will use for the race block.
 * @param choice set only on the re-send from the consent screen; each is honoured only if it is still on offer.
 */
export function evaluateCheckpoint(
  input: GeneratorInput,
  stored: Plan | null,
  loads: ReadonlyMap<number, WeeklyLoad> | null,
  displayUnits: DistanceUnits,
  planStart: string = formatDate(nextMonday()),
  choice?: CheckpointChoice,
): CheckpointOutcome {
  if (!stored || !isBaseBuildPlan(stored) || !loads) {
    return { ok: false, status: 409, telemetry: null,
      body: { error: 'There is no base-building plan to check.', reason: 'checkpoint_no_base_build' } }
  }
  const staged = stagedRaceOf(stored)
  const checkpointWeek = staged?.checkpoint_week ?? stored.weeks.length
  const observed = observedCheckpointKm(stored, loads, checkpointWeek)
  const longest = observedLongestRunKm(stored, loads, checkpointWeek)
  const telemetry: EngineTelemetry = { event: 'plan_checkpoint_evaluated', detail: {
    observed_km: observed, observed_longest_km: longest,
    planned_km: Number((stored.meta as unknown as Record<string, unknown>).base_build_target_km ?? 0),
    door_km: staged?.door_km ?? null, staged: !!staged, race_distance_km: input.race_distance_km,
  } }
  if (observed === null || longest === null) {
    // Design Board amendment 8: never a typed number. The first option is a way to get the runs in front of us.
    // ⚠️ NOT "Log a run" (approved words, withheld): a manual log is dated today, after the weeks the checkpoint reads,
    // so it could never change this answer (`NO-RUNNER-CHECKPOINT-LOG-DATE-01`). A later race keeps it from a dead end.
    const options: CheckpointOption[] = [{ kind: 'connect_health' }, { kind: 'later_race' }]
    return { ok: false, status: 422, telemetry, body: { error: NO_RUNS_HEADING, reason: 'checkpoint_no_runs', options } }
  }
  const afterWalkRunStart = !!(stored.meta as unknown as Record<string, unknown>).walk_run_start_weeks
  const short = !!staged && observed < staged.door_km
  const noFit = !!staged && !staged.target_found
  if (staged && (short || noFit)) {
    // Each option exists only where its producer builds a plan we would hand over (`stagedRacePlan.ts`).
    // ⚠️ LAZY, AND IN THE SCREEN'S ORDER (code review 2026-10-25): each producer is a full generate-validate-audit, and
    // extend runs the target search, so they are tried in order and only until two are found. A re-send stops at its
    // choice. A choice is honoured ONLY if it is one of the options the screen showed, never because its producer
    // happens to build.
    const afterWalkRun = afterWalkRunStart
    type Built = { kind: 'extend'; plan: Plan } | { kind: 'half' | 'run_walk'; input: GeneratorInput }
    const producers: (() => Built | null)[] = [
      () => { const p = short ? extendedStagedPlan(input, observed, longest, staged, planStart, afterWalkRun) : null; return p ? { kind: 'extend', plan: p } : null },
      () => { const i = halfSameDayInput(input, observed, longest, planStart); return i ? { kind: 'half', input: i } : null },
      () => { const i = runWalkFinishInput(input, observed, longest, planStart); return i ? { kind: 'run_walk', input: i } : null },
    ]
    const offered: Built[] = []
    for (const make of producers) {
      if (offered.length >= 2) break
      const b = make()
      if (!b) continue
      offered.push(b)
      if (b.kind === choice) break
    }
    const chosen = choice ? offered.find(b => b.kind === choice) : undefined
    if (chosen) {
      telemetry.detail.choice = chosen.kind
      if (chosen.kind === 'extend') {
        // The same gate `runEngine` puts on every staged plan it produces (code review: this path returned unchecked).
        enforceViolations(gateViolations(chosen.plan, input, 'saved'))
        return { ok: true, telemetry, plan: chosen.plan }
      }
      return { ok: true, telemetry, input: carryWalkRun(ownAck(chosen.input, input), afterWalkRunStart) }
    }
    // Recommended first; at most three (Design Board amendment 7), and a later race always kept as the last (E1).
    const options: CheckpointOption[] = [
      ...offered.map(b => b.kind === 'extend'
        ? { kind: 'extend' as const, weeks: stagedRaceOf(b.plan)!.checkpoint_week }
        : { kind: b.kind }),
      { kind: 'later_race' },
    ]
    telemetry.detail.options = options.map(o => o.kind)
    // C3 — the race block is only built at or above the plan's target: below it §111 might still admit the runner,
    // but into a first week that is a leap. The founder's approved words (2026-10-24), via `checkpointCopy.ts`.
    if (short) {
      return { ok: false, status: 422, telemetry, body: {
        error: `${notPassedHeading(observed, displayUnits)} ${notPassedWhy(staged.door_km, staged.race_distance_km, displayUnits)}`,
        reason: 'checkpoint_not_reached', observed_km: observed, target_km: staged.door_km,
        race_distance_km: staged.race_distance_km, options,
      } }
    }
    // C4 — no clean target existed for this runner's race date, so even at the door the race block would not be one
    // we would hand over. The runner chooses (ADR-012); the engine does not build it silently. "Two ways" only where
    // there are two; otherwise the observed figure, said plainly (Design Board amendment 5).
    return { ok: false, status: 422, telemetry, body: {
      error: options.length === 2 ? CHOOSE_HEADING : notPassedHeading(observed, displayUnits),
      reason: 'checkpoint_choose', observed_km: observed, race_distance_km: staged.race_distance_km, options,
    } }
  }
  // C1 + C2 — what they RAN, marked observed so §29 does not discount it, and the long run they recorded.
  return { ok: true, telemetry, input: carryWalkRun(ownAck(checkpointRaceInput(input, observed, longest), input), afterWalkRunStart) }
}

/** R5 — a race block built from a plan that began with a walk-run start keeps the run-walk prescription. */
function carryWalkRun(i: GeneratorInput, after: boolean): GeneratorInput {
  return after ? { ...i, after_walk_run_start: true } as GeneratorInput : i
}

/**
 * §44's acknowledgement is the RUNNER's, not ours (code review 2026-10-25). `checkpointRaceInput` sets it so the producer
 * tests can measure a block at all; the block the runner actually gets carries what the request carried, so a runway
 * that shrank into §44's warn band since signup shows the warning and its acknowledge step (MODIFY-WARN-ACK-01).
 */
/** ONRAMP-SPACING-01 — the spacing rules apply to a plan its producer stamped as built under them. */
/** The two arguments `validateBaseBuildBlock` needs, derived from a built plan and
 *  its input. **EXPORTED because it was COPIED.** `lib/marketing/marketingPlan.ts`
 *  hand-wrote these two lines to validate a published staged page and spelled the
 *  blocked-days field `days_cannot_run` — which does not exist on `GeneratorInput`.
 *  A cast silenced tsc, so `blocked` was permanently `[]` and a staged entry with
 *  blocked days would have reported false INV-PLAN-ONRAMP-SPACED violations. One
 *  owner, so the next caller cannot invent a third spelling. */
export function spacingOpts(plan: Plan, input: GeneratorInput) {
  return {
    spaced: (plan.meta as unknown as Record<string, unknown>).onramp_spaced === true,
    blocked: input.days_cannot_train ?? [],
    volumeCappedInjury: volumeCappedRampOf(plan),
    // BASEBUILD-NO-LONG-RUN-01 — §116 Am. 13 holds a ramp its producer stamped as built under it (new plans only).
    ...((plan.meta as unknown as Record<string, unknown>).onramp_long_run === true
      ? { longRun: { longestRecentRunKm: input.longest_recent_run_km, daysAvailable: input.days_available } } : {}),
    // BASEBUILD-DURATION-01 — §116 Am. 14: the stated weekday limits (the budget-held test) and the producer's stamp.
    budget: { day_budgets: input.day_budgets, max_weekday_mins: input.max_weekday_mins },
    placed: (plan.meta as unknown as Record<string, unknown>).onramp_placed === true,
    // BASEBUILD-DURATION-UNBENCHMARKED-01 — §116 Am. 15's stamp: every run carries its minutes (new plans only).
    priced: (plan.meta as unknown as Record<string, unknown>).onramp_priced === true,
  }
}

function ownAck(built: GeneratorInput, request: GeneratorInput): GeneratorInput {
  const { acknowledged_prep_warning: _set, ...rest } = built as GeneratorInput & { acknowledged_prep_warning?: boolean }
  const own = (request as GeneratorInput & { acknowledged_prep_warning?: boolean }).acknowledged_prep_warning
  return (own ? { ...rest, acknowledged_prep_warning: own } : rest) as GeneratorInput
}

type GapClass = ComposePlanWithFoundationResult['gapClass']

/** An ops event the ENGINE computed and the CALLER records. The payload is the
 *  engine's own derivation (`derivedLevelsFor`, `effectiveStartKm`, `assessOnRamp`);
 *  writing it to a table is the caller's (ADR-003). Splitting it this way is what
 *  lets the engine stay free of the service-role client while still owning the
 *  thing only it can compute. */
export interface EngineTelemetry {
  event: 'plan_refused_by_design' | 'plan_input_refused' | 'plan_staged_for_race' | 'plan_checkpoint_evaluated'
  detail: Record<string, unknown>
}

export type EngineOutcome =
  /** A race plan, composed and validated. */
  | {
      kind: 'plan'
      /** The plan to return or stream. Foundation weeks composed (ADR-020). */
      plan: Plan
      /**
       * The foundation-FREE plan, exposed deliberately and not as a leak.
       *
       * ⚠️ §57 keeps foundation-week copy away from the model, which ADR-020's own
       * blast-radius table confirms is correct BY DESIGN. So `enrich()` and
       * `generateFreeIntro()` must both receive THIS plan, while the revert ladder
       * needs `plan` above as its source of rule copy. The caller genuinely needs
       * both, and naming them is better than letting it guess.
       *
       * 🔴 DO NOT MUTATE IT AND READ `plan`. That was
       * `FOUNDATION-META-ALIAS-01` — for 30 days the route stamped
       * `rulePlan.meta.plan_intro` and returned the composed plan, which cost every
       * delayed-start free runner CA-01's intro entirely. `composePlanWithFoundation`
       * now always returns a fresh `meta`, so the two are never the same object.
       */
      rulePlan: Plan
      gapClass: GapClass
      /** Reused by the caller's enrichment baseline rather than re-validating the
       *  same plan a second time (ENRICH-ATTRIB-01). */
      composeViolations: Violation[]
    }
  /** §118 / P-15 — the runner asked for a base build and gets one. Its own plan
   *  object: no enrichment, no foundation composition, both shaped for a race block. */
  | { kind: 'base_build'; plan: Plan
      /** NO-RUNNER-TURNED-AWAY-01: set when the base build is a STAGED race plan the engine chose instead of a §111
       *  refusal, so the runner who would have been refused is countable. Null for a runner-accepted base build. */
      telemetry?: EngineTelemetry | null }
  /** A designed refusal, or an out-of-range input field. Always 422, never 500. */
  | {
      kind: 'refusal'
      status: 422
      body: Record<string, unknown>
      /** GENERATE-500-NO-TRACE-01 (2026-10-16): `InputFieldError` now records
       *  `plan_input_refused`. It used to carry null — preserved through ENGINE-ENTRY-01
       *  "rather than tidied", never ruled — so a runner refused on a §55 field left no
       *  trace, the same blind spot as a crash. Still answered FIRST, before any
       *  designed-refusal telemetry is computed. */
      telemetry: EngineTelemetry | null
    }

export interface EngineRequest {
  input: GeneratorInput
  tier: Tier
  /** Client intent about WHICH plan to build, read off the raw body by the caller.
   *  Deliberately not on `GeneratorInput`: it is not an attribute of the runner, and
   *  putting it there would leak a UI decision into every grid that sweeps those
   *  fields. */
  acceptBaseBuild?: boolean
  /** ADR-015 — the CALLER reads the runner's units and passes them in. The engine
   *  never looks up a preference; a distance string assembled without them is the
   *  units defect ADR-015 exists to prevent. */
  displayUnits: DistanceUnits
  /** Defaults to next Monday, exactly as the route derived it. Overridable so a
   *  test or a support reproduction can pin it. */
  planStart?: string
  /** Defaults to the wall clock. Forwarded to `generateRulePlan`'s `todayOverride` as well
   *  as to the foundation composition, so pinning it pins BOTH — it did not until
   *  2026-11-10 (`PARITY-STAGED-BLIND-01`), and a pinned caller silently got a plan built
   *  half against the pin and half against the clock.
   *  NOTE it still does not make the engine fully deterministic: `applyVdotDiscount` reads
   *  the real clock when a benchmark is present, which is deliberate
   *  (`docs/contracts/engine.md` § The clock). That is now the ONLY clock leak. */
  today?: string
  /** ADR027-B2B-PROFILE part 1 — the runner's stored facts, read by the route through
   *  `fetchRunnerFacts`. Absent (a test, a script, or a failed read) means the request alone, exactly
   *  as before. ⚠️ CARRIED, NOT PRESCRIBED FROM: the profile's settings and observed blocks are read by
   *  no planner until B4 (coaching ruling STARTVOL-OBSERVED-01), so this changes no plan. */
  facts?: RunnerFacts
  /** The instant the route read the facts at, so the observed windows and the profile's `as_of`
   *  describe the same moment. Defaults to the wall clock. */
  clock?: Date
}

/**
 * The synchronous engine path, end to end.
 *
 * Order is preserved EXACTLY as the route ran it, because several of these steps
 * are observable and one ordering was load-bearing: `InputFieldError` is answered
 * before any telemetry is computed, and the four designed refusals record their
 * event BEFORE the branch-specific response so a new refusal type cannot be added
 * without it (REFUSAL-TELEMETRY-01).
 *
 * Throws only on a GENUINE fault, which the caller must map to 500.
 */
export function runEngine(req: EngineRequest): EngineOutcome {
  const { input, tier, displayUnits } = req
  // ONE clock read (it was two: `nextMonday()` and `new Date()`), so a request straddling midnight
  // cannot default its plan start and its `today` from different days.
  const clock = req.clock ?? new Date()
  const planStart = req.planStart ?? formatDate(nextMonday(clock))
  const today = req.today ?? formatDate(clock)

  // ADR027-B2-PROFILE — L1's profile, built ONCE, and the facts this function used to derive
  // inline (levels, effective start km, both weeks-to-race counters) are read from it. Since B2b the
  // route hands in the runner's stored facts; without them it is the request alone. The engine
  // prescribes from the request either way until B4.
  // ⚠️ `asOf: clock`, NOT `today`: the refusal telemetry this replaces measured §10's staleness ramp
  // and `weeksUntilRaceSigned` to the wall clock even when a caller pinned `today`, and B2a changes no
  // output. In production `today` is unpinned, so the two are the same date.
  // B2b: the route's facts when it read them, re-pinned to THIS input (the engine prescribes from
  // `input`, so the profile must describe the same request). `as_of` is resolved in the runner's
  // timezone (ARCH-ENG-019); an unset zone is flagged `unknown` by `resolveAsOf`.
  const facts = req.facts ? { ...req.facts, input } : factsFromInput(input)
  const profile = buildRunnerProfile(facts, { asOf: clock, timezone: facts.settings?.timezone ?? null, planStart })
  // `weeksBetweenLocal` returns NaN for a race date that does not parse; the profile carries that as
  // null, and the producers below were always handed the NaN, so it is restored for them here.
  const runway = profile.weeks_to_race.plan ?? NaN

  // 🔴 `accept_base_build` IS HONOURED BEFORE GENERATION, NOT INSIDE THE REFUSAL
  // CATCH, AND THE OLD PLACEMENT WAS UNSOUND (`BASEBUILD-ADJUST-REBUILD-01`).
  //
  // It used to live only inside `catch (err) { if (err instanceof BaseVolumeError) }`,
  // so "give me the base build" was honoured ONLY IF the race generator happened to
  // refuse this input. Fine for P-15's original flow and unsound for a runner who
  // already HAS a base-build plan and is editing it, because §111's refusal is not
  // stable under the edits the Adjust sheet offers. ⚠️ MEASURED on the two live
  // base-build plans: of 8 editable keys, ONE flips §111 from refusing to admitting
  // (Tom at `days_available: 3`) — which under the old placement would have silently
  // handed a base-build runner a RACE PLAN.
  //
  // So the intent is unconditional, guarded only by whether a base build is a thing
  // this runner can have at all.
  if (req.acceptBaseBuild && getRunningApplies(input)) {
    const { plan } = generateGetRunningPlan(input, planStart, runway)
    // §116 Am. 14 — a block the runner's budget holds flat is not offered as one (`budget_cannot_climb`).
    if (budgetCannotClimb(plan, input)) {
      const refused = mapRefusal(new BudgetCannotClimbError(input), input, planStart, displayUnits, profile)
      if (refused) return refused
    }
    // 🔴 THIS BRANCH RETURNED WITHOUT A VALIDATOR CALL FOR THE LIFE OF THE FEATURE (§116
    // Amendment 12). The staged branch below has always validated; this one ran nothing, so the
    // plan kind built for people who cannot yet run was the one kind reaching a runner
    // unvalidated — against ADR-020's `INV-PLAN-SINGLE-CONSTRUCTION`. It could not be wired
    // before that amendment, because the per-run-step arm was firing on §2's own ramp and the
    // noise would have been fatal in development and test.
    // 🔴 BOTH ARMS, AND MY FIRST CUT RAN ONLY ONE ON A FALSE PREMISE — found by code review.
    // I wrote *"`validateStagedRace` is deliberately NOT run: a standalone base build has no race
    // block"*. The first clause is true and the conclusion does not follow: since
    // `GETRUNNING-WALKRUN-FLOOR-01` (2026-11-12) that function returns `validateWalkRunStart(plan)`
    // when there is no `staged_race`, and **a plan with no `staged_race` is every plan this producer
    // makes** — so skipping it dropped the walk-run ladder gate wired for THIS producer three days
    // earlier. Its own header says so in as many words. **Every other caller pairs the two.**
    // ADR-027 B3 exit: the gate (verifier + held checks), the same as every other plan this entry returns.
    enforceViolations(gateViolations(plan, input, 'saved'))
    return { kind: 'base_build', plan }
  }

  let rulePlan: Plan
  try {
    // 🔴 `today` IS FORWARDED, AND FOR 202 OF 418 SAMPLED PARITY ROWS IT WAS NOT
    // (`PARITY-STAGED-BLIND-01` code review, 2026-11-10). `req.today` reached the
    // FOUNDATION COMPOSITION below and stopped there, so generation read its own
    // `formatDate(new Date())` — `buildRulePlanOnce`'s `todayOverride ?? formatDate(new
    // Date())`. A caller that pinned `today` got a plan whose `foundation_gap_class` came
    // from the pinned date and whose `foundation_weeks_planned` came from the wall clock,
    // and **9 of 162 sampled plans hashed differently a week apart with the engine
    // untouched**. `EngineRequest.today` documents itself as overridable "so a test or a
    // support reproduction can pin it" and named ONE residual leak; there were two.
    //
    // ✅ ZERO PRODUCTION DELTA, which is why this is a defect fix and not a change.
    // `today` is `req.today ?? formatDate(new Date())` and the ONLY production caller
    // (`app/api/generate-plan/route.ts`) passes no `today`, so the forwarded value is the
    // same date `generateRulePlan` would have computed. It is strictly MORE correct: one
    // clock read instead of two, so a request straddling midnight can no longer build a
    // plan against two different days.
    rulePlan = generateRulePlan(input, tier, planStart, undefined, today)
  } catch (err) {
    // NO-RUNNER-TURNED-AWAY-01 (§116 Am. 9) — a §111 refusal becomes a plan FOR THE RACE: base building to a checkpoint,
    // the race block built only once the checkpoint passes on observed volume. On by default since 2026-10-25; `=0` is the off-switch,
    // so with the flag off this branch is never entered and the refusal below is byte-identical to before.
    // Phase D: below §116's running floor nobody has §113's long run, so §113 refuses first and §111 is never reached.
    // The walk-run start is their staging (Q3); §111's door is found with §113's floor as the long run, and §113 itself
    // is asked at the checkpoint on the long run they ran (C2).
    const doorKm = onRampEnabled() ? stagingDoorKm(err, input, planStart) : null
    if (doorKm !== null) {
      const staged = generateStagedRacePlan(input, planStart, doorKm)
      // §116 Am. 14 — a staged ramp the runner's stated budget holds flat is withheld, and the runner falls through to
      // the refusal below: §111/§113's own answer, carrying §118's offer if THAT block climbs and the levers if not.
      if (staged && !budgetCannotClimb(staged, input)) {
        enforceViolations(gateViolations(staged, input, 'saved'))
        const s = stagedRaceOf(staged)!
        return {
          kind: 'base_build', plan: staged,
          telemetry: { event: 'plan_staged_for_race', detail: {
            race_distance_km: input.race_distance_km, current_weekly_km: input.current_weekly_km,
            effective_start_km: Math.round(profile.volume.effective_start_km.value * 10) / 10, door_km: s.door_km,
            ramp_weeks: s.checkpoint_week, race_weeks: s.race_weeks, reaches_door: s.reaches_door,
            days_available: input.days_available, goal: input.goal, training_age: input.training_age,
          } },
        }
      }
    }
    const refusal = mapRefusal(err, input, planStart, displayUnits, profile)
    if (refusal) return refusal
    // Not a refusal: a genuine engine fault. The caller owns the 500.
    throw err
  }

  // ADR-020 Option A — `composePlanWithFoundation` is the SINGLE owner of
  // post-generation `plan.weeks` mutation. This entry point CALLS it; it must never
  // reimplement it, which would be the second orchestration path ADR-020 exists to
  // prevent. It re-validates unfiltered, so both tiers' checks see foundation weeks.
  const { plan, gapClass, violations } =
    composePlanWithFoundation(rulePlan, input, today, input.foundation_decision)
  enforceViolations(violations)
  plan.meta.foundation_gap_class = gapClass

  return { kind: 'plan', plan, rulePlan, gapClass, composeViolations: violations }
}

/**
 * §118 / P-15 — **NO REFUSAL LEAVES WITHOUT SOMETHING TO DO**, and the founder's directive after the board twice
 * ruled zero rejection unreachable by coaching: *"we can't just say no, go away."*
 *
 * 🔴 THIS WAS WRITTEN INSIDE THE `BaseVolumeError` BRANCH, UNDER A COMMENT READING *"the only refusal that can
 * carry an OFFER"* (§118 Am. 4, Coaching Board 2026-11-06, `STAGED-HM-DOOR-01`). **§118's own principle is not
 * §111-scoped:** *"A runner **whose base no race plan can safely build from** is given a get-running plan."* §113
 * refuses for exactly that reason, and its refusal returned the message and nothing else. A defect against documented
 * intent, not a new decision — which is why the board ruled it a fix rather than an extension.
 *
 * ⚠️ `reachesRaceDoor` IS ANSWERED PER RULE, BECAUSE THE DOOR IS A DIFFERENT QUANTITY PER RULE. §111's door is
 * WEEKLY VOLUME; §113's is a LONG RUN. Handing §111's comparison to a §113 refusal would underwrite *"a race plan
 * opens up at the end of it"* with a test of the wrong thing — and that sentence is a commitment (SLT 2026-09-20:
 * *"when it does not happen, the runner concludes you lied, and they will be right"*).
 *
 * ⚠️ THE COPY IS UNCHANGED, DELIBERATELY. Both variants read on weekly volume and are the founder's and the SLT's;
 * only the PREDICATE behind `reaches_race_door` differs. New copy here would be a brand decision this board cannot take.
 *
 * ⚠️ `getRunningApplies` IS STILL `effectiveStartKm > 0`, SO A DECLARED ZERO GETS NO OFFER FROM HERE. That is
 * §118's own predicate and its table starts at 2 km/week; for a declared zero the answer is §117's walk-run start,
 * which is reached through staging. ⚠️ **Where staging ALSO fails (a runway too short for it), such a runner still
 * receives nothing** — ⚕️ Sims raised it, the chair filed it, and it is not fixed here.
 */
/* eslint-disable-next-line -- see below */
/**
 * **Does a race plan ACTUALLY open at the end of this base build?** — the one owner, read by §113's offer and §111's.
 *
 * ⚠️ INSERTED ABOVE `getRunningOffer`, WHOSE OWN JSDoc FOLLOWS THIS ONE. Code review 2026-11-07 caught that the
 * §118/P-15 block below — all of it about `reachesRaceDoor`, `getRunningApplies` and the two copy variants —
 * was left documenting this function instead of the one it was written for. Both comments are now anchored.
 *
 * 🔴 WHY IT IS A FUNCTION AND NOT AN EXPRESSION WRITTEN TWICE. §113's offer was fixed on 2026-11-06 to answer this by
 * GENERATING the race block at the checkpoint, because a volume-only test cannot see §44's prep floor; the first cut
 * of that fix probed at `planStart`, counted the base-build weeks twice, and promised **168 of 196** runners a race
 * plan for a date already past. §111's offer still carried the volume-only form, and §111 Am. 4 made it reachable at
 * the half: measured at `cw 6 / lr 5 / runway 9`, it told the runner `reaches_race_door: true` after **8 weeks of
 * base building on a 9-week runway** (code review, 2026-11-07). **Two callers, one subtle expression, and the subtle
 * part has already been wrong once — so it gets an owner rather than a second copy.**
 */
function raceDoorOpens(input: GeneratorInput, planStart: string): (plan: Plan, endsAtKm: number, weeks: number) => boolean {
  return (plan, endsAtKm, weeks) => {
    // ⚠️ §18's COHERENCE GUARD, AT THE PROBE AND NOWHERE ELSE. This pairs a DOOR volume with the longest session of
    // the WHOLE block, so it can produce `longest 7.2 > weekly 7` — an input the wizard cannot post, which trips
    // `INV-INPUT-LONGEST-LE-WEEKLY`. That throws under `NODE_ENV=development`/`test` (`enforceViolations`), and
    // `raceBlockVerdict` re-throws anything that is not a DESIGNED refusal, so the probe threw **out of `runEngine`**
    // — a 500 where a 422 belonged, invisible in production because production only logs.
    // ⚠️ The clamp was first put in `checkpointRaceInput` itself and that was wrong: the REAL checkpoint pairs an
    // observed MEAN with an observed MAX, which legitimately disagree, and clamping there rewrote a real runner's
    // longest run. Here it only ever makes the PROBE's runner look less prepared, which is the safe direction.
    // 🔴 FAIL CLOSED — code review, 2026-11-07. This runs `generateRulePlan` inside `mapRefusal`, so a
    // non-designed throw turns a designed **422 refusal into a 500**. §111's refusal could not fail this way before
    // the offer probe was added to it. Fixing the one known trigger (§18's coherence guard, above) fixes the
    // instance; this closes the CLASS, and the direction is the safe one: a probe that cannot answer
    // "does a race plan open?" must not answer YES.
    try {
      return raceBlockVerdict(
        probeCheckpointInput(input, endsAtKm, plan.weeks), addWeeksIso(planStart, weeks),
      ).refusal === null
    } catch { return false }
  }
}

/**
 * §116 Am. 14 — what rides a §111/§113 refusal: §118's offer when its block climbs, or, when the runner's stated weekday
 * limit holds it flat, the levers (`budget`) IN PLACE of the offer. The refusal keeps its own reason, body and telemetry
 * (code review of e9878cce: replacing it dropped §111's alternatives and recorded the wrong rule).
 */
function offerOrLevers(getRunning: ReturnType<typeof getRunningOffer>, input: GeneratorInput): Record<string, unknown> {
  if (getRunning === 'budget_cannot_climb') return { budget: new BudgetCannotClimbError(input).budget }
  return getRunning ? { get_running: getRunning } : {}
}

function getRunningOffer(
  input: GeneratorInput, planStart: string, runway: number, displayUnits: DistanceUnits,
  reaches: (plan: Plan, endsAtKm: number, weeks: number) => boolean,
): Record<string, unknown> | 'budget_cannot_climb' | null {
  if (!getRunningApplies(input)) return null
  const { plan, endsAtKm, weeks } = generateGetRunningPlan(input, planStart, runway)
  // §116 Am. 14 — never offer a block the runner's budget holds flat. Said, not swallowed: the caller answers with the
  // levers (founder 2026-11-20), because a refusal that once carried an offer and now carries nothing is a dead end.
  if (budgetCannotClimb(plan, input)) return 'budget_cannot_climb'
  const reachesRaceDoor = reaches(plan, endsAtKm, weeks)
  // ADR-015 owns every distance string; this module never formats one itself.
  // ⚠️ NO FALLBACK STRING. The first cut wrote `?? `${Math.round(endsAtKm)} km`` and PREF-SWEEP-01's guard caught
  // it: a unit glyph welded to an interpolated value is the defect ADR-015 exists to prevent. `formatDistance` returns
  // null only on a non-finite input, so the branch is the honest way to say that.
  const label = formatDistance(endsAtKm, displayUnits)
  if (!label) return null
  return {
    weeks,
    ends_at_km: Math.round(endsAtKm * 10) / 10,
    reaches_race_door: reachesRaceDoor,
    // ⚠️ THE COPY SHIPS WITH THE OFFER, from its single owner, rather than being assembled client-side. Two
    // variants keyed on `reaches_race_door` (SLT 2026-09-20), and the non-clearing one must say NOTHING about a race —
    // a rule a client-side template would be free to break.
    title: baseBuildOfferTitle(),
    line: baseBuildOfferLine({ weeks, endsAtKm, reachesRaceDoor, distanceLabel: label }),
    why: baseBuildOfferWhy(),
  }
}

/**
 * Every designed refusal → the 422 the client already renders, plus the event the
 * caller should record. Returns null for anything that is NOT a refusal, so the
 * caller re-throws it.
 *
 * ⚠️ MATCHED BY TYPE AND BY `error.name`, NEVER BY MESSAGE. `isDesignedRefusal` is
 * the single owner of "was that throw the engine working?", and the messages are
 * runner-facing copy that changes — REFUSAL-COPY-02 recorded a tone rewrite
 * breaking four checks across three files.
 */
function mapRefusal(
  err: unknown,
  input: GeneratorInput,
  planStart: string,
  displayUnits: DistanceUnits,
  profile: RunnerProfile,
): Extract<EngineOutcome, { kind: 'refusal' }> | null {
  const runway = profile.weeks_to_race.plan ?? NaN
  // §55 — critical input validation. Answered FIRST and with NO telemetry, exactly
  // as the route did: `isDesignedRefusal` is false for this, so recording it here
  // would be a new event, not a refactor.
  if (err instanceof InputFieldError) {
    return {
      kind: 'refusal', status: 422,
      // The FIELD, never its value: an age or a heart rate is the runner's data, and
      // which field refused is what tells "tried and failed" from "never tried".
      telemetry: { event: 'plan_input_refused', detail: { field: err.field, race_distance_km: input.race_distance_km } },
      body: { error: err.message, field: err.field, value: err.value, range: err.range },
    }
  }

  if (!isDesignedRefusal(err)) return null

  // REFUSAL-TELEMETRY-01 — computed for EVERY designed refusal at one site, so a new
  // refusal type cannot be added without it.
  const telemetry: EngineTelemetry = {
    event: 'plan_refused_by_design',
    detail: {
      rule: (err as Error).name,
      race_distance_km: input.race_distance_km,
      current_weekly_km: input.current_weekly_km,
      effective_start_km: Math.round(profile.volume.effective_start_km.value * 10) / 10,
      longest_recent_run_km: input.longest_recent_run_km,
      days_available: input.days_available,
      // REFUSAL-TELEMETRY-LEVEL-01 — this used to be `input.fitness_level`, the
      // API-level STRUCTURAL override the wizard never sends, so 20 refusal events
      // carried no level at all. Both halves are recorded because they answer
      // different questions: what the runner SAID and what the engine ASSESSED, and
      // a refusal where they disagree is the interesting one. Read from the profile, whose
      // levels are `derivedLevelsFor`'s (ADR027-B2-PROFILE), so they cannot drift from what
      // generation would use.
      fitness_level_declared: profile.levels.declared?.value ?? null,
      fitness_level_assessed: profile.levels.assessed_structural.value,
      fitness_level_structural: profile.levels.structural.value,
      fitness_level_intensity: profile.levels.intensity.value,
      fitness_level_api_override: profile.levels.api_override?.value ?? null,
      training_age: input.training_age,
      goal: input.goal,
      // 🔴 `reason` distinguishes a hard refusal from a warning the runner could have
      // acknowledged. Without it, 12 of 20 PrepTimeError events were unusable for
      // exactly the question `PREP-ACK-NO-WRITER-01` needed answering.
      reason: (err as { reason?: unknown }).reason ?? null,
      // The DISPLAY counter (`weeksUntilRaceSigned`), kept distinct from the planning one.
      weeks_to_race: profile.weeks_to_race.display,
      // §116 — WOULD an on-ramp have been offered, and how long?
      //
      // ⚠️ RECORDED EVEN WHEN THE FLAG IS OFF, deliberately: it is the only way the
      // 76%-offered figure gets checked against real runners instead of a synthetic
      // grid, and it must accrue BEFORE the flag flips or there is nothing to compare
      // against. Calls `assessOnRamp` directly rather than the flag-gated
      // any flag-gated path, because the flag governs what the RUNNER sees, never what we
      // can measure.
      ...(err instanceof BaseVolumeError ? {
        onramp: assessOnRamp(input, err.base.min_base_km, runway),
      } : {}),
    },
  }

  // §44 — prep time. Structured so the client can render the warning plus
  // alternatives and re-submit with `acknowledged_prep_warning: true`.
  if (err instanceof PrepTimeError) {
    return {
      kind: 'refusal', status: 422, telemetry,
      body: {
        error: err.message, reason: err.reason, prep: err.prep,
        requires_acknowledgment: err.reason === 'warn_unacknowledged',
      },
    }
  }

  // §52 — days availability. Same shape as §44 so the client renders both the same
  // way: a hard refusal with alternatives, or a warning to acknowledge.
  if (err instanceof DaysAvailableError) {
    return {
      kind: 'refusal', status: 422, telemetry,
      body: {
        error: err.message, reason: err.reason, days: err.days,
        requires_acknowledgment: err.reason === 'warn_unacknowledged',
      },
    }
  }

  // §113 — long-run readiness. Same 422 shape as §44/§52/§111 so the "not yet"
  // screen renders every refusal identically.
  if (err instanceof LongRunReadinessError) {
    // §118 Amendment 4 — the offer follows §118's own scope, not §111's branch.
    //
    // 🔴 AND `reaches_race_door` IS ANSWERED BY GENERATING THE RACE PLAN, NOT BY CLEARING §113. My first cut tested
    // *"does the base build's longest run reach §113's floor"*, which is the rule that refused them — and it is not
    // enough. A §113-refused MARATHON runner can clear §113's 5 km and still be refused by §111 on weekly volume, and
    // the sentence this underwrites is *"a race plan opens up at the end of it"*, which the SLT ruled a commitment:
    // *"when it does not happen, the runner concludes you lied, and they will be right"* (2026-09-20).
    //
    // ⚠️ THE LESSON WAS ALREADY WRITTEN DOWN, TWENTY LINES BELOW, in `finishRescues`: a gate cannot see a bound that
    // is checked after the plan is built, **"an offer that gets refused again is worse than no offer at all"**, and the
    // only honest answer is to generate it and look. Clearing ONE refusal is the same mistake in a new place.
    //
    // So: build the race plan from where the base build actually ends — its endpoint volume and its own longest
    // session, through `checkpointRaceInput`, the single owner of that input — and ask whether anything still refuses.
    // Costs one generation on the refusal path only. ⚠️ "Generates" is the bar, NOT the checkpoint's stricter "clean":
    // the claim is that a plan opens, not that it is the best block we could build.
    const getRunning = getRunningOffer(
      input, planStart, runway, displayUnits,
      // 🔴 THE CHECKPOINT IS WHERE THE BASE BUILD ENDS, NOT `planStart` — code review, 2026-11-06. Passing
      // `planStart` counted the base-build weeks twice: on a 10-week runway the probe asked whether a race plan
      // generates in the 10 weeks that START today, while the base build consumes all ten of them. So the offer
      // could claim *"a race plan opens up at the end of it"* about a race day that has already passed.
      raceDoorOpens(input, planStart),
    )
    return {
      kind: 'refusal', status: 422, telemetry,
      body: {
        error: err.message, reason: 'long_run_readiness', readiness: err.readiness,
        ...offerOrLevers(getRunning, input),
      },
    }
  }

  // §111 — the base-build ceiling, and the only refusal that can carry an OFFER.
  if (err instanceof BaseVolumeError) {

    // §116's offer USED to be attached here as `onramp`, behind the flag, and nothing ever rendered it; worse, its
    // presence suppressed the base-building offer below, so switching the flag on would have left a refused runner
    // with the message alone (found 2026-10-24, before anything changed in production). With the flag on, a
    // stageable runner never reaches this branch (NO-RUNNER-TURNED-AWAY-01 returns the staged plan above), so the
    // offer could only ever have been null: deleted, not left as a second, unrendered answer.

    // §118 / P-15 — NO REFUSAL LEAVES WITHOUT SOMETHING TO DO. The founder's
    // directive after the board twice ruled zero rejection unreachable by coaching:
    // *"we can't just say no, go away."*
    //
    // ⚠️ IT MUST NOT IMPLY A MARATHON FOLLOWS. Most of this cohort finish above
    // §117's door with weeks to spare and genuinely can come back; a 2 km/week runner
    // will not. `reaches_race_door` says which, so the copy can tell the truth per
    // runner rather than in general.
    //
    // ⚠️ THIS DESCRIBES a base build; it does not BUILD one. The accept branch lives
    // at the top of `runEngine`, above the generation attempt, and leaving a second
    // copy here would be two producers of one decision — the exact unsoundness that
    // moved it (`BASEBUILD-ADJUST-REBUILD-01`).
    // §111's door is WEEKLY VOLUME. Unchanged: same predicate, same copy, same owner — the body moved into
    // `getRunningOffer` so §113 could have it too, and this call is byte-equivalent to what was here.
    // 🔴 §111's OWN DOOR **AND** THE RACE DOOR — code review, 2026-11-07. This read `endsAtKm >= min_base_km`
    // alone: §111's door IS weekly volume, so that half is right and stays. What it could not see is whether a race
    // block then GENERATES in the weeks that remain. §111 Am. 4 made the gap reachable at the half, where
    // `stagingApplies` fails on a short runway and this offer is the only thing the runner gets: at `cw 6 / lr 5 /
    // runway 9` it promised `reaches_race_door: true` after **8 weeks of base building**, leaving one week for a half
    // marathon block that §44's prep floor refuses. The SLT ruled on exactly this class — *"when it does not happen,
    // the runner concludes you lied, and they will be right"* (2026-09-20).
    // ⚠️ BOTH CONDITIONS, not either: reaching the volume is §111's requirement and the race block generating is
    // §118's promise. A runner can satisfy one and not the other, which is why the AND is the fix and swapping the
    // predicate would have traded one false offer for another.
    const doorOpens = raceDoorOpens(input, planStart)
    const getRunning = getRunningOffer(input, planStart, runway, displayUnits,
      (plan, endsAtKm, weeks) => endsAtKm >= err.base.min_base_km && doorOpens(plan, endsAtKm, weeks))
    return {
      kind: 'refusal', status: 422, telemetry,
      body: {
        error: err.message,
        reason: 'base_volume',
        base: err.base,
        ...offerOrLevers(getRunning, input),
      },
    }
  }

  // §116 Am. 14 — the runner's stated budget holds the base build at its first week. Same 422 as §111, with the levers.
  if (err instanceof BudgetCannotClimbError) {
    return {
      kind: 'refusal', status: 422, telemetry,
      body: { error: err.message, reason: 'budget_cannot_climb', budget: err.budget },
    }
  }

  // `isDesignedRefusal` said yes and no branch claimed it, which means a fifth
  // refusal type was added without a response shape. Re-throw rather than invent
  // one: a silent generic 422 would be worse than the 500 the caller will give.
  return null
}
