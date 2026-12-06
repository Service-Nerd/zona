import type { Plan, GeneratorInput } from '@/types/plan'
import type { Violation } from './invariants'
import { storedPlanInput } from './storedPlanInput'
import { withProfileHr, type ProfileHr } from './rebuildInput'
import { gateViolations } from '@/lib/engine/gate'

/**
 * "Validate a plan we have already stored", and "validate a plan being saved".
 * Since the B3 cut-over both judge through the gate, and the KIND dispatch (which
 * constitution applies to this plan) lives in the verifier's `rulesFor`. The history
 * below is why that dispatch exists.
 *
 * ── WHY THIS EXISTS, AND IT WAS PREDICTED IN WRITING ─────────────────────────
 * `baseBuildValidate.ts`'s own header says it already:
 *
 *   "A SEPARATE VALIDATOR, NOT AN EXEMPTION... A base-build plan has no race
 *    week, no taper, no quality and no peak, so running it through
 *    `validatePlan` would fire a long tail of rules describing a race block it
 *    is not."
 *
 * The daily audit ran `validateReshapedPlan` over every stored plan without ever
 * asking what kind of plan it was. So the long tail fired, every night, on the
 * only two base-build plans in the fleet.
 *
 * 🔴 MEASURED AGAINST PRODUCTION, 2026-10-09:
 *
 *   plan_kind      plans   errors   mean
 *   (race)            32      262    8.2
 *   base_build         2      101   50.5     ← 28% of the whole fleet's errors
 *
 * Every one of those 101 is a phantom. The codes are
 * `INV-PLAN-PREP-TIME-STATUS-ANNOTATED`, `INV-PLAN-DIFFICULTY-ANNOTATED`,
 * `INV-PLAN-COMPRESSION-CLASSIFICATION` and friends — the validator asking a
 * plan with no start line whether it has annotated its prep time.
 *
 * ⚠️ THIS IS THE SECOND DAY RUNNING THAT THE CHECKER WAS THE BROKEN THING. On
 * 2026-10-08 one audit arm reported 49 phantom violations across 19 plans because
 * `week: 0` means "plan-wide" to the invariant layer and "a foundation week" to
 * ADR-020. Same shape: a correct rule pointed at a population it does not
 * describe. The founder's standing instruction covers exactly this — "when a plan
 * and a rule disagree, work out which one is wrong before you call anything a
 * defect."
 *
 * ── WHAT THIS DOES *NOT* DISPATCH, AND THE NUMBER ────────────────────────────
 * ✅ **`plan_kind: 'maintenance'` IS NOW DISPATCHED (AUDIT-MAINTENANCE-KIND-01,
 * 2026-10-09).** It was previously declared as a known gap here, on the grounds that
 * `validateMaintenanceBlock` needs three arguments a stored plan's meta does not
 * carry. That was true and is now fixed at the source: the maintenance route stamps
 * `source_base_weekly_km`, `source_run_days_per_week` and `source_injured`, because
 * that route is the only place all three exist.
 *
 * ⚠️ A plan without the stamp falls through to the race validator rather than
 * returning clean. Measured: **0 maintenance plans in production**, so a
 * stamp-at-construction fix reaches 100% of the future population and strands
 * nobody — the rare case where "new plans only" is complete rather than a caveat.
 */
export function isBaseBuildPlan(plan: Plan | null | undefined): boolean {
  return plan?.meta?.plan_kind === 'base_build'
}



/**
 * For the DAILY AUDIT **and for the ADJUST PATH** — every caller that holds a plan
 * already stored and must ask whether it is still valid. It judges through the gate
 * under the `stored` policy, from the persisted input, which tolerates a legacy plan
 * whose race week has already passed. (Until ADR-027 B8 a race plan went to the old
 * `validateReshapedPlan`, which the gate replaced.)
 *
 * ⚠️ IT SAID "DAILY AUDIT" ALONE UNTIL 2026-11-03, AND THE NARROW NAMING IS PART OF WHY
 * THE OTHER CALLER WAS MISSED (`RESHAPE-VALIDATOR-KIND-01`). `/api/adjust-plan` went on
 * calling `validateReshapedPlan` directly for a month, so the 3 base-build plans in
 * production were refused on every adjustment for 121 phantom violations while this
 * function returned 0 for the same plans. A single owner that documents only one of its
 * consumers reads like a special case rather than a policy.
 */
export function validateStoredPlan(plan: Plan, reshapedWeekN?: number): Violation[] {
  return gateViolations(plan, storedPlanInput(plan), 'stored', { reshapedWeekN })
}


/**
 * For the SAVE PATH, which holds the input it generated from.
 *
 * ⚠️ DELIBERATELY the `saved` policy, NOT `stored`. The stored policy skips
 * `INV-PLAN-COVERS-RACE-DATE` and `INV-PLAN-RACE-ON-RACE-DAY` because a reshape of
 * a legacy plan cannot be held to them — correct there, and a weakening of the save
 * gate if reused here. Two policies, one gate: the dispatch is shared, the strictness
 * is not.
 */
export function validateSavedPlan(plan: Plan, input: GeneratorInput): Violation[] {
  return gateViolations(plan, input, 'saved')
}


/**
 * For a REPAIR SCRIPT, which holds a plan already stored and must judge it STRICTLY
 * (STORED-PLAN-VALIDATOR-INPUT-01, 2026-11-08).
 *
 * 🔑 ONE LINE, BECAUSE BOTH HALVES ALREADY EXISTED AND NEITHER WAS BEING USED.
 * `validateSavedPlan` owns the kind dispatch plus the strict constitution;
 * `storedPlanInput` owns the input a stored plan was built from. Eight scripts were
 * hand-rolling the second and skipping the first, which cost them §116's dispatch (so a
 * base-build plan read as a race plan missing its taper) AND the meta-first level merge.
 *
 * ⚠️ STRICT, NOT THE RESHAPE VARIANT, and that is the decision. `validateStoredPlan`
 * filters out `INV-PLAN-COVERS-RACE-DATE` and `INV-PLAN-RACE-ON-RACE-DAY` because a
 * reshape of a legacy plan cannot be held to them. A repair script is not a reshape: it
 * asks "is this plan sound", and silently dropping two whole-plan invariants would weaken
 * every one of the eight call sites, which all use the strict validator today.
 *
 * `overlay` is for the fields a script legitimately knows better than the stored answers do
 * — the profile's confirmed heart rate (REBUILD-HR-FROM-PROFILE-01), or a benchmark the
 * runner gave the wizard that `generator_input` never carried. Defined keys only; see
 * `storedPlanInput`.
 */
export function validateRepairedPlan(
  plan: Plan,
  opts?: {
    /** The runner's CURRENT profile heart rate, which `generator_input` does not track
     *  (REBUILD-HR-FROM-PROFILE-01). Composed through `withProfileHr`, the owner of that
     *  rule, so the `max_hr_source` handling is not written out a second time here. */
    profile?: ProfileHr | null
  },
): Violation[] {
  return gateViolations(plan, withProfileHr(storedPlanInput(plan), opts?.profile), 'repaired')
}

// 🔴 THERE WAS AN `overlay?: Partial<GeneratorInput>` HERE AND IT HAD ZERO CALLERS —
// decorative config by this repo's own definition, found by code review the hour it shipped.
// Its docstring named `recal-live-repair`'s benchmark injection as the consumer, and that
// script does not call this function; it kept `validateSavedPlan(p, storedPlanInput(p))`.
// **I wrote a parameter, documented its footguns at length, and never wired it.** When a
// caller genuinely needs a field the stored answers do not carry, add it back with that
// caller in the same commit — and the warning that earned its keep is worth repeating here:
// pass the DELTA, never a whole input, or the persisted `fitness_level` wins over meta's and
// undoes the merge this path exists for (§79, RUNWALK-ASSESSED-LEVEL-01).
