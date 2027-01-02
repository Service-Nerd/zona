// ADR-027 B4z (`ADR027-B4Z-GENERATE-LADDER`, 2026-12-05): THE CREATE PATH'S CONSTRUCTION SEARCH, moved out of
// `ruleEngine.ts`. `generateRulePlan` builds a candidate with L3's `buildPlan`, and where §95 Am. 1's deload yield or
// §98's onset ladder applies, builds others and picks between them by asking the GATE (`lib/engine/gate.ts`). L3 may
// not do this itself: it may not import the judge of its own output (ARCH-ENG-001), and it reads no clock
// (ARCH-ENG-005), so `buildRulePlanOnce` resolves the clock-dependent defaults here from `wallClock()`.
// `ruleEngine.ts` re-exports `generateRulePlan`, so its importers are unchanged.
import type { GeneratorInput, Plan } from '@/types/plan'
import { nextMonday, formatDate } from './length'
import { GENERATION_CONFIG } from './generationConfig'
import { enforceViolations } from './invariants'
import { reconcileLoadResidualNote, RAMP_RESIDUAL_CODES } from './loadResidualNote'
import { placeTuneUpClearOfRamp } from './tuneUpPlacement'
import { assessBaseBuild, baseVolumeRefusal, BaseVolumeError } from './baseVolume'
import { validateInputFields, coherentGoal, PrepTimeError, DaysAvailableError, InputEnumError, InputFieldError } from './inputs'
import { LongRunReadinessError } from './longRunReadiness'
import { V1_SESSION_CATALOGUE, isHillSession, type SessionCatalogueRow } from './sessionCatalogueData'
import { catalogueRowFor } from './catalogueLink'
import { hasHillRestrictingInjury, ruleLabelCarriesHillStrides } from './neuromuscular'
import { wallClock } from './wallClock'
import { judgeForConstruction, judgeRulesForConstruction } from '@/lib/engine/gate'
import { refreshWeekCopyIfStale } from '@/lib/engine/planner/weekCopy'
import { buildPlan, climbShape, gentlerClimb, type ClimbRequest } from '@/lib/engine/planner/buildPlan'
import type { Tier } from '@/lib/engine/planner/tier'

// ─── §98 — the §1 yield ladder (Coaching Board CB-ONSET-YIELD-01, 2026-09-10) ──
//
// §89 grants a demonstrably-ready runner a shorter all-easy base so quality
// starts sooner. Measured 2026-09-10, that grant BREACHES §1 on its own: over a
// 240-plan grid, 34 of 212 gated plans exceeded their distance ceiling (worst
// HM@3d 29.5% against 20%), and the SAME cells with the gate closed produced
// ZERO breaches. 11 of the 34 carried no §57 foundation block at all, so §91's
// on-ramp credit — which the defect was originally filed against — is an
// amplifier, not the cause.
//
// THE BOARD RULED §1 BINDS AND THE ONSET YIELDS. This is §97's own stated
// disposition ("the on-ramp yields, not the ceiling"), applied where §97's two
// gates could not reach: they set the base CAP, and §91's credit then subtracts
// from it, so base landed at 0 whether the gate granted or denied.
//
// WHY A LADDER AND NOT A NUMBER. Three threshold-shaped levers were measured and
// died, the last decisively: breaches occur at `ceiling_fraction × days_available`
// of 0.60 AND 1.25, so no proxy separates them. This measures the actual §1 share
// instead of predicting it — there is no constant to drift, and the breach becomes
// impossible by construction rather than caught afterwards (CB-FOUNDATION-DENOM-01:
// "a defect class that cannot occur beats a check that catches it").
//
// THE BOUND IS THE LOAD-BEARING PART. An unbounded ladder fixed all 34 breaches
// and introduced a regression: one runner ended up with a LATER first quality
// session than the same runner ungated (effective on-ramp 6 vs 5) — which is
// exactly the §91 non-monotonicity defect, where demonstrating readiness makes
// your plan more conservative. So the ladder never walks past the ungated
// runner's EFFECTIVE on-ramp (base + §57 foundation weeks, per §91 — the runner
// cannot tell the two apart), and if no rung complies within that bound it
// returns the genuinely ungated plan. That is the ladder's true terminal rung,
// and it is §1-clean by measurement.
//
// MEASURED, bounded, over the same 240-plan grid: 178 plans clean at full
// benefit (84% of the gated cohort keep §89 untouched) · 33 corrected within the
// bound (rungs 1/2/3 = 13/16/4) · 1 fell back to ungated · §1 breaches remaining
// ZERO · plans worse than ungated ZERO. Mean cost to a corrected plan +1.71
// on-ramp weeks, max +3.
//
// The §1 check runs on the BARE plan, which is only sound because
// CB-FOUNDATION-DENOM-01 (2026-09-10) made §1 count main-plan weeks only — the
// bare and assembled verdicts are now identical, so the ladder does not need the
// ADR-020 compose path.
// REFUSAL-FINISH-ROUTE-01 — would this runner get a plan if they asked to
// FINISH rather than to run a time?
//
// ⚠️ GENERATED, NOT PREDICTED. §117's eligibility gate is necessary and NOT
// sufficient: its adequacy bound (peak long run >= FINISH_GOAL_RUNWALK_MIN_PEAK_LR_KM)
// is checked on the BUILT plan and throws afterwards. Measured on a predicate
// built from the gate alone: 11 of 45 offers led to a second refusal. The only
// honest answer is the plan itself.
//
// ⚠️ RE-ENTRANCY GUARDED. The probe calls back into generateRulePlan, which can
// refuse, which would probe again. The depth counter makes that impossible; it
// is safe as a module-level value because generation is synchronous.
let finishProbeDepth = 0
function finishGoalWouldGenerate(
  input: GeneratorInput, tier: Tier,
  planStart?: string, today?: string,
): boolean {
  if (input.goal === 'finish') return false   // no goal left to switch to
  if (finishProbeDepth > 0) return false      // never probe from inside a probe
  finishProbeDepth++
  try { generateRulePlan({ ...input, goal: 'finish' }, tier, planStart, undefined, today); return true }
  catch { return false }
  finally { finishProbeDepth-- }
}

export function generateRulePlan(
  rawInput: GeneratorInput,
  tier: Tier,
  planStart?: string,
  catalogue: SessionCatalogueRow[] = V1_SESSION_CATALOGUE,
  todayOverride?: string,
): Plan {
  return generate(rawInput, tier, planStart, catalogue, todayOverride, false)
}

/** A refusal: the inputs cannot be served. Anything else a generation throws is a defect and must stay loud. */
const isRefusal = (e: unknown) => e instanceof BaseVolumeError || e instanceof PrepTimeError || e instanceof DaysAvailableError
  || e instanceof InputEnumError || e instanceof InputFieldError || e instanceof LongRunReadinessError

// `twin`: §135's healthy-twin question (below). The twin is asked, never delivered, so it is not put to the
// constitution (which throws in test and logs in production, for a plan no runner receives), its base-build refusal
// skips the finish-goal probe (a third generation), and it does not ask its own twin.
function generate(
  rawInput: GeneratorInput,
  tier: Tier,
  planStart: string | undefined,
  catalogue: SessionCatalogueRow[],
  todayOverride: string | undefined,
  twin: boolean,
): Plan {
  // §22 / GOAL-COHERENCE-01 — normalised by its single owner, which the
  // validator calls too. See `coherentGoal` in inputs.ts for why one side
  // fixing this was not enough.
  const input = coherentGoal(rawInput)

  // How each candidate was built, so §45 Am. 5 can rebuild the chosen one and change nothing but its long-run climb.
  const builtWith = new Map<Plan, [number, boolean, boolean]>()
  const build = (relax: number, ungated: boolean, avoidPos2 = true, climb?: ClimbRequest) => {
    const plan = buildRulePlanOnce(input, tier, planStart, catalogue, todayOverride, relax, ungated, false, avoidPos2, climb)
    builtWith.set(plan, [relax, ungated, avoidPos2])
    return plan
  }

  // ADR027-B4Z: the two SEARCHES ask the gate — the judge `runEngine` applies to the plan this returns — so the
  // ladder cannot pick a candidate by a verdict the final judgement does not share. `finalise` below asks it too.
  //
  // 🔴 A rule that THROWS comes back from the verifier as an ordinary-looking `unverified: ` finding (code review,
  // B4z). Read as a verdict, a crashing §1 check would make every rung "breach" and quietly cost every §89 runner
  // their early onset, and would count as an error in §95's comparison. The old checker let the exception surface;
  // this does too, so a broken check fails loudly instead of steering construction.
  const judged = (plan: Plan) => {
    return judgeForConstruction(plan, input, 'generateRulePlan')
  }
  const breachesIntensity = (plan: Plan) =>
    judged(plan).some(v => v.code === 'INV-PLAN-INTENSITY-DISTRIBUTION')

  // §45 Amendment 5 (LR-STEP-SIZE-01) — the plan's own longest run, reached in smaller steps. Each candidate is the
  // SAME plan with a gentler climb, and replaces it only if the gate finds nothing more on it, rule by rule, and the
  // runner gives up nothing (`gentlerClimb`). Its own disclosure is left out of that count: one 40% step becoming two
  // of 21% is the point. Asked last, of the one plan the searches below chose.
  const spreadClimb = (chosen: Plan): Plan => {
    // Not for a plan nobody receives: §135's twin, the finish-goal probe, or one `finalise` is about to refuse (the
    // climb never moves the biggest week, so it never moves that refusal).
    if (twin || finishProbeDepth > 0 || assessBaseBuild(chosen, input).exceeded) return chosen
    const shapeOf = (p: Plan) => climbShape(p, input)
    const now = shapeOf(chosen)
    if (now.worstPct <= GENERATION_CONFIG.LONG_RUN_CLIMB_TRIGGER_PCT) return chosen
    // Rule by rule AND week by week, with how far a load rule was passed: one finding swapped for a worse one is not "nothing more".
    const findings = (p: Plan) => {
      const n = new Map<string, { count: number; rise: number }>()
      for (const v of judged(p)) {
        if (v.code === 'INV-PLAN-LR-NEW-TERRITORY') continue
        const key = `${v.code} ${v.week ?? ''}`, at = n.get(key)
        n.set(key, { count: (at?.count ?? 0) + 1, rise: Math.max(at?.rise ?? 0, v.ramp?.rise_pct ?? 0) })
      }
      return n
    }
    let before: Map<string, { count: number; rise: number }> | null = null
    for (const mode of ['shift', 'drop'] as const) {
      let fromPct: number = GENERATION_CONFIG.LONG_RUN_CLIMB_AIM_PCT
      const tried: string[] = []
      for (let t = 0; t < GENERATION_CONFIG.LONG_RUN_CLIMB_MAX_TRIES; t++) {
        const climb: ClimbRequest = { fromPct, mode, usedPct: null, tried }
        const plan = build(...builtWith.get(chosen)!, climb)
        if (climb.usedPct == null) break
        fromPct = climb.usedPct + GENERATION_CONFIG.LONG_RUN_CLIMB_RETRY_STEP_PCT
        const shape = shapeOf(plan)
        if (!gentlerClimb(now, shape) || plan.meta.volume_profile !== chosen.meta.volume_profile) continue
        before ??= findings(chosen)
        if (Array.from(findings(plan)).some(([key, f]) => {
          const was = before!.get(key)
          return !was || f.count > was.count || f.rise > was.rise + 0.1
        })) continue
        // The first that passes: `drop` is asked only where no same-size week passes (§45 Am. 5).
        if (chosen.meta.deload_position2_yielded) plan.meta.deload_position2_yielded = true
        return plan
      }
    }
    return chosen
  }

  // §91 — the on-ramp the RUNNER counts: all-easy main-plan base weeks plus the
  // §57 foundation weeks that will be prepended ahead of week 1.
  const effectiveOnRamp = (plan: Plan) =>
    plan.weeks.filter(w => w.n >= 1 && w.phase === 'base').length
    + (plan.meta.foundation_weeks_planned ?? 0)

  const finalise = (plan: Plan, yielded?: { rungs: number; bound: number }) => {
    if (yielded) {
      plan.meta.onset_yield = { ...yielded, effective: effectiveOnRamp(plan) }
    }
    // §111 — the base-build ceiling. Refuse (with the base to reach) before the
    // generic invariant throw, so the runner gets the structured "not yet"
    // refusal and its alternatives rather than a bare violation. Thrown here, on
    // the single exit path, so every candidate the ladder can return is checked
    // against the plan it actually delivers. Mirrors the §44/§52 refusals.
    const bb = assessBaseBuild(plan, input)
    if (bb.exceeded) throw new BaseVolumeError(
      baseVolumeRefusal(bb, input, !twin && finishGoalWouldGenerate(input, tier, planStart, todayOverride)))

    // §135 — "No hill sessions, for your <injury>" is TRUE only if the same runner without that injury would have had a
    // hill. The planner stamps it from this plan's own rotation, which diverges from the twin's the moment §21 changes
    // a pool's size, so the twin is built and asked. It was asked for CAPPED runners only (§81 Am. 4's re-selection
    // widens the divergence there) and uncapped runners kept the planner's claim. HILL-STAMP-TWIN-01 (2026-12-18)
    // extends it to every runner: cohortGrid stride 199 × four hill-restricting injuries, 6 of 174 uncapped stamps
    // were false, at a cost of one more generation (mean 5.1 ms) for a runner whose plan carries the stamp. The twin
    // carries no hill-restricting injury, so it cannot recurse; a twin that will not generate leaves the claim as made.
    if (!twin && plan.meta.adjustments?.some(a => a.kind === 'no_hills')) {
      const healthy = { ...input, injury_history: (input.injury_history ?? []).filter(i => !hasHillRestrictingInjury([i])) }
      let twinHasHill = true
      try {
        const twinPlan = generate(healthy, tier, planStart, catalogue, todayOverride, true)
        // A hill is a hill catalogue row or §28 Am. 1's hill strides, both of which §21 withholds. Strides carry no
        // structured marker; `ruleLabelCarriesHillStrides` reads the label its own module writes.
        twinHasHill = twinPlan.weeks.some(w => Object.values(w.sessions ?? {}).some(sn => {
          if (!sn) return false
          const row = catalogueRowFor(sn, catalogue)
          return (!!row && isHillSession(row)) || ruleLabelCarriesHillStrides(sn.label)
        }))
      } catch (e) { if (!isRefusal(e)) throw e /* a refused twin keeps the planner's claim */ }
      if (!twinHasHill) {
        const rest = plan.meta.adjustments.filter(a => a.kind !== 'no_hills')
        if (rest.length) plan.meta.adjustments = rest
        else delete (plan.meta as { adjustments?: unknown }).adjustments
      }
    }

    // COPY-STALE-GEN-01 (2026-09-19) — WEEK COPY IS REFRESHED ON THE GENERATION
    // PATH, NOT ONLY ON RESHAPE.
    //
    // ⚠️ THE REPAIR ALREADY EXISTED AND THE GENERATOR COULD NOT REACH IT.
    // `refreshWeekCopyIfStale` detects a week whose label/theme promise work
    // the sessions do not contain and rewrites both. It had exactly ONE caller:
    // `app/api/adjust-plan/route.ts`. So a plan whose copy went stale DURING
    // GENERATION shipped stale, and only a later reshape would ever fix it.
    //
    // ⚠️ MEASURED: 96 of the 100K envelope's plans shipped with error-severity
    // violations — `INV-PLAN-COPY-MATCHES-SESSIONS` and
    // `INV-PLAN-RECALIBRATION-HAS-SESSION` on a week labelled "Build — recovery
    // + benchmark" whose theme promises "one hard effort in the middle" and
    // whose three sessions are all easy. Every one was 3 days/week at 100K on a
    // 26-week runway. In PRODUCTION these ship: `enforceViolations` throws only
    // under development/test and otherwise logs.
    //
    // ⚠️ WHY THE COPY WENT STALE, WHICH IS THE ACTUAL BUG: the label reads
    // `hasBenchmark` — a FACT, `sessions.some(type === 'hard')` — so it was
    // correct when written. A later post-pass removed the hard session and
    // nothing re-read the copy. Identical shape to LONG-SESSION-FUEL-01 hours
    // earlier, where a duration read at placement was 116 min against the 124
    // the runner receives. A value computed mid-pipeline is stale by the end of
    // it; copy about sessions belongs AFTER every pass that can move a session.
    //
    // It runs here, immediately before validation, so nothing can mutate a
    // session between the refresh and the check.
    for (const w of plan.weeks) refreshWeekCopyIfStale(plan, w.n)

    // §78 — AND THE METADATA FOLLOWS THE PLAN TOO, WHICH IS THE PRINCIPLE'S
    // OWN WORDING AND WAS ONLY HALF TRUE.
    //
    // `recalibrationWeeks` is built inside the week loop and already gates on
    // the FACT (`sessions.some(type === 'hard')`) rather than the intent —
    // §78's comment says so explicitly. But it is computed MID-PIPELINE, and a
    // later pass removes the hard session, so the array kept a week that no
    // longer holds a benchmark. Fixing the copy alone left
    // `INV-PLAN-RECALIBRATION-HAS-SESSION` still firing on all 96 plans.
    //
    // Recomputed from the finished weeks. §78: "the metadata follows the
    // produced plan, never the intent" — this is that sentence, applied at the
    // point the plan is actually produced.
    //
    // Coaching Board EXEMPT: a defect fix restoring documented intent. It
    // changes no prescription; it stops the plan claiming a session it does
    // not contain.
    if (plan.meta.recalibration_weeks?.length) {
      const real = plan.meta.recalibration_weeks.filter(n => {
        const w = plan.weeks.find(x => x.n === n)
        return !!w && Object.values(w.sessions ?? {}).some(sn => sn?.type === 'hard')
      })
      if (real.length) plan.meta.recalibration_weeks = real
      else delete (plan.meta as { recalibration_weeks?: number[] }).recalibration_weeks
    }

    // ADR-027 B8: the gate, where the old checker ran until the ramp findings carried their numbers. Many tests call
    // `generateRulePlan` directly and rely on this throw in development and test; `runEngine` gates the result again.
    // `judged`, so a ramp check that crashes fails the build instead of silently dropping the runner's note (code review).
    if (twin) return plan
    const violations = judged(plan)
    // INJURY-PEAK-JUMP-01 (Coaching Board 2026-10-28) — the ramp residual is written FROM the
    // checks' verdict (lib/plan/loadResidualNote.ts). A note cannot create a violation, so the
    // same verdict is then enforced.
    reconcileLoadResidualNote(plan, violations, input)
    enforceViolations(violations)
    return plan
  }

  // §95 Amendment 1 (Coaching Board 2026-09-15) — THE POSITION-2 PREFERENCE
  // YIELDS TO §1, exactly as §89's onset does under §98.
  //
  // Re-locating a deload changes session COMPOSITION, not just placement: the
  // board's measured table showed a marathon going [4,8,12] -> [2,6,10], which
  // turns former-recovery week 12 into a quality-carrying loading week (+1
  // hard) while the earlier placements shed 3 running sessions. Numerator up
  // AND denominator down, so the §1 share crosses the ceiling — 19.6% against
  // MARATHON's 18% (10 hard / 51 running), reproduced exactly by the sweep.
  //
  // Position-2 is a PREFERENCE (§95 is a `warn`) and §1 is a ceiling, so the
  // preference gives way and the plan reverts to §87's placement. Same shape as
  // §98: measure the actual share rather than predict it, so there is no
  // constant to drift and no proxy to be wrong.
  // The yield triggers on ANY error the §87 placement does not also have, not
  // on §1 alone. The board ruled against §1 because that is the breach its table
  // measured, but the MECHANISM is composition drift — re-locating a deload
  // changes which weeks carry quality — and that drift also breaks §53's
  // variety cap (`progressive_tempo` 5 times against a cap of 4, same plan).
  // A preference that costs a ratified ceiling is not worth its benefit
  // whichever ceiling it is, so the comparison is "did this make things worse
  // than §87's placement", answered by measurement rather than by listing codes.
  const errorCount = (plan: Plan) =>
    judged(plan).filter(v => v.severity === 'error').length

  const withPos2 = build(0, false)
  let atFullBenefit = withPos2
  if (errorCount(withPos2) > 0) {
    const basePlacement = build(0, false, false)
    if (errorCount(basePlacement) < errorCount(withPos2)) {
      atFullBenefit = basePlacement
      atFullBenefit.meta.deload_position2_yielded = true
    }
  }

  // Not §89-gated, or already compliant: the overwhelming majority. No extra work.
  if (!atFullBenefit.meta.early_quality_onset || !breachesIntensity(atFullBenefit)) {
    return finalise(spreadClimb(atFullBenefit))
  }

  const ungatedPlan = build(0, true)
  const bound = effectiveOnRamp(ungatedPlan)

  for (let rung = 1; rung <= GENERATION_CONFIG.ONSET_YIELD_MAX_RUNGS; rung++) {
    const candidate = build(rung, false)
    // Never trade a §1 breach for the §91 defect.
    if (effectiveOnRamp(candidate) > bound) break
    if (!breachesIntensity(candidate)) return finalise(spreadClimb(candidate), { rungs: rung, bound })
  }

  return finalise(spreadClimb(ungatedPlan), { rungs: 0, bound })
}

/**
 * One generation attempt. The plan itself is built by L3's `buildPlan` (ADR-027 B4y); this wrapper keeps what
 * `lib/engine` may not do: resolve the clock-dependent defaults, validate the input (which reaches the clock
 * through `assertPlausibleBenchmark`), and put the chosen plan to the constitution.
 */
function buildRulePlanOnce(
  input: GeneratorInput,
  tier: Tier,
  planStart?: string,
  catalogue: SessionCatalogueRow[] = V1_SESSION_CATALOGUE,
  // INTENSITY-FOUNDATION-BLIND-02 — `today` is an INPUT to generation, not an
  // ambient fact. It decides the §57 gap class and therefore how many all-easy
  // foundation weeks §91 credits against the base on-ramp, so a caller that
  // pins `planStart` while leaving `today` to the wall clock is generating a
  // plan for a timeline that does not exist.
  //
  // That is exactly what the property sweep was doing: PLAN_START is pinned to
  // 2026-04-27, `gapDays` clamps negatives to 0, so generation saw gap 0 ('none',
  // zero foundation weeks) for all 16,038 plans while the sweep then composed
  // 3-week blocks against its own synthetic `today`. Generation and composition
  // were reasoning about different calendars — the two-writer split §91's own
  // single-owner comment exists to prevent — which is why the sweep could not
  // execute this file's foundation path at all, and why its results drifted with
  // the wall-clock date despite a pinned seed.
  //
  // Production passes nothing and keeps the wall clock, unchanged.
  todayOverride?: string,
  // §98 — set by the ladder in generateRulePlan. Never passed by production callers.
  onsetRelax = 0,
  suppressEarlyOnset = false,
  // Intermediate rungs are candidates, not deliveries — only the CHOSEN plan is
  // put to the constitution, or a discarded attempt would throw in dev/test.
  validate = true,
  // §95 Amendment 1 — set by the yield in generateRulePlan. Never passed by production callers.
  deloadAvoidPosition2 = true,
  // §45 Am. 5 — set by `spreadClimb` in generateRulePlan. Never passed by production callers.
  climb?: ClimbRequest,
): Plan {
  // ONE read: planStart's default, `today` and the `generated_at` stamp all come from the same instant, so a generation
  // straddling midnight cannot start the plan from one date and stamp it with another (code review, B4y).
  const now = wallClock()
  const planStartIso = planStart ?? formatDate(nextMonday(now))
  const today = todayOverride ?? formatDate(now)

  // CoachingPrinciples §55 — reject nonsense / out-of-range inputs before
  // any other logic. Distinct from §44 (prep-time) and §50 (HR fallbacks):
  // L-01 rejects values that can't be reasoned about (age:0, resting_hr:0,
  // max_hr:50). Throws InputFieldError.
  // ⚠️ Not covered by the one read above: its benchmark-plausibility check (`assertPlausibleBenchmark`) defaults `today`
  // to its own clock, and that default is baselined in `determinism.test.ts` under `lib/plan/inputs.ts`.
  validateInputFields(input)

  const plan = buildPlan(input, tier, planStartIso, catalogue, today, now, now.toISOString(),
    onsetRelax, suppressEarlyOnset, deloadAvoidPosition2, climb)

  // §32 Am. 1 — the tune-up leaves a ramp-warned week BEFORE anything judges this candidate, so the §95/§98 searches
  // never count a callout the plan will not ship with. Only a plan that carries one pays for the ramp verdict.
  if (plan.weeks.some(w => !!w.tune_up_callout)) {
    placeTuneUpClearOfRamp(plan, judgeRulesForConstruction(plan, input, 'generateRulePlan', RAMP_RESIDUAL_CODES))
  }

  // Constitutional review — verify the plan honours its own coaching principles. In dev and test, throw on errors so
  // the matrix / property tests fail loudly; in prod, log + return the plan. A rule that could not be evaluated
  // throws in every environment (`judgeForConstruction`, ADR-027 B8). The one caller passes `validate = false`.
  if (validate) enforceViolations(judgeForConstruction(plan, input, 'generateRulePlan'))

  return plan
}
