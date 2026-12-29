// ADJUST-ENGINE-ENTRY-01 — the adaptive engine's single entry point.
//
// 🎯 WHY THIS EXISTS. `ENGINE-ENTRY-01` (`1c10f90d`) gave `/api/generate-plan` one
// door: eighteen engine imports became seven and the route stopped being the
// orchestrator. `/api/adjust-plan` was the remaining route in the same shape —
// **fourteen** engine modules, sequenced by the handler — so extracting the engine
// would have made all fourteen public API surface. `lib/plan/engine.ts` is the
// pattern this file follows; read its header first, because every constraint it
// records applies here unchanged.
//
// ⚠️ WHAT THIS DELIBERATELY DOES NOT TAKE. The reasons are not stylistic, and two
// of them differ from generate-plan's, which is why they are argued rather than
// copied:
//
//   - **auth, tier and the paywall.** `isFeatureAllowed('dynamic_reshape_r20',
//     tier)` answers **403**, not 422, and it is a COMMERCIAL gate: a second
//     consumer of a hosted engine would not apply Zonna's price list. ADR-003
//     makes the route the auth boundary. Moving it inside would turn a paywall
//     into a 200 carrying an empty outcome.
//   - **every Supabase read and write.** The six queries, `fetchWeeklyLoad`,
//     `savePlanForUser`, `recordAdjustmentCheck`, the `plan_adjustments` insert.
//     `ENGINE-PURITY-GATE-01` exists to keep them out. ⚠️ AND MOVING
//     `savePlanForUser` WOULD BREAK AN UNRELATED GATE: `planRouteClient.test.ts`
//     derives its population from every `savePlanForUser` call in `app/api` and
//     floors it at eight.
//   - **telemetry.** `recordOpsEvent('reshape_invalid' | 'plan_save_failed')`,
//     the notification sends. The engine COMPUTES, the caller RECORDS — the same
//     split `runEngine` uses for its refusal telemetry.
//   - 🔴 **THE PROMPT BUILDERS, AND THIS IS NOT THE SAME ANSWER AS THE VALIDATOR.**
//     `buildAdjustmentExplanationPrompt` takes `units` — a display preference —
//     and assembles runner-facing voice for a model this engine may not call.
//     ADR-006 makes that pass silent and optional, so its failure must not be an
//     engine outcome. ⚠️ **But `acceptAiSummary` below IS the engine's**, because
//     it does not ask *"is this good copy?"* — it asks *"does this prose
//     contradict what I changed?"*, and **the engine is the only thing that knows
//     what changed.** A hosted engine that returned a reshape without publishing
//     that check would make every consumer re-derive it, which is the
//     `SESSION-KM-01` class. Prompts out, validator in.
//
// 🔑 SO THE HONEST COUNT IS 14 → 5, NOT 14 → 1. The five the route keeps are the
// entry point, `canUseFeature` (the 403), `weeklyActualLoad` (`fetchWeeklyLoad` is
// I/O) and the two prompt builders above. ⚠️ **AND THERE IS A SIXTH THE OLD GATE
// COULD NOT SEE**: `getCurrentWeekIndex` and `savePlanForUser` arrive through the
// `@/lib/plan` BARREL (`lib/plan.ts`), and `engineContract.test.ts`'s reader
// required `@/lib/plan/` — the same hole as the `@/lib/coaching/` one
// `ENGINE-ENTRY-01` closed, one character further along. The reader now counts the
// barrel too, so the figure is **14 → 5 on the old reader, 15 → 6 on the widened
// one**, and both are stated rather than whichever is flattering.
//
// ⚠️ `getCurrentWeekIndex` STAYS IN THE ROUTE OUT OF NECESSITY, not doctrine: the
// week number scopes three of the route's own Supabase queries, so it must be
// known BEFORE this engine is called. It is passed in.
//
// 🔴 THE CONSTITUTIONAL CHECK RUNS HERE; THE REACTION DOES NOT. `validateReshapedPlan`
// is called inside, and the error-severity violations are RETURNED. The route keeps
// its own dev/test throw and its production `reshape_invalid` ops event verbatim,
// because the two differ from `generate-plan`'s `enforceViolations` in message and in
// side effect, and a refactor that quietly changes which error text appears is the
// thing this file exists to avoid.
//
// ⚠️ NO `next/` IMPORTS, SO NO `NextResponse`. The outcome is a plain value and the
// route wraps it. That is what makes the row→signal assembly testable for the first
// time: it used to be gated by GREPPING THE ROUTE'S SOURCE, in two separate files,
// one of which says so in its own comment — *"the ROUTE is where the axes are
// assembled ... which is why this reads the shipped source."*

import { sessionKmSelfPaced } from '@/lib/plan/sessionDistance'
import { carriesStrides } from '@/lib/plan/neuromuscular'
import {
  checkAdjustmentTriggers,
  isInjurySkip,
  restDayChoices,
  fatigueWordsSaid,
  FATIGUE_WORDS,
  withNoteBesidePrescribed,
  type AdjustmentCheckInput,
  type ProposedAdjustment,
} from './planAdjustment'
// WATCHED-SIGNALS-DISCLOSURE-01 — re-exported so the route keeps its one engine door.
export { changesSessions } from './planAdjustment'
import { assessFatigueWindow } from './fatigueAccumulation'
import { holdLaterLongRuns, writeLaterLongRuns, type LaterLongRun } from './laterLongRuns'
import { computeReshapeMagnitude, type ReshapeMagnitude } from './reshapeMagnitude'
import { recordQualityDowngrade } from './qualityDowngrade'
import { COACHING_RULE_ENGINE_VERSION, SWAP_TO_EASY_NOT_REFUSED_BY, LONG_RUN_SHORTFALL_CONSECUTIVE, INJURY_SKIP_NOT_REFUSED_BY, DONE_RUN_NOT_REFUSED_BY } from './constants'
import { priorWeeks, EMPTY_LOAD, type WeeklyLoad } from './weeklyActualLoad'
import { computeSessionDiff } from './diff/sessionDiff'
import { claimsLaterWeeksUnchanged, validateSummaryAgainstDiff } from './diff/validateAiSummary'
import { isLongRun, isQualitySession } from '@/lib/plan/sessionRole'
import { orderedWeekSessions } from '@/lib/plan/weekSessions'
import { effectiveDayIndexes, type SessionOverride } from '@/lib/plan/effectiveSessions'
import { findWeekByN, lastWeekN, weekIndexOfN } from '@/lib/plan/weekResolution'
import { type Violation } from '@/lib/plan/invariants'
import { validateStoredPlan } from '@/lib/plan/validateStoredPlan'
import { placeTuneUpClearOfRamp } from '@/lib/plan/tuneUpPlacement'
import { reconcileReentryNote } from '@/lib/engine/explain/planNoteTruth'
import { classifyReshapeViolations } from './reshapeIntroduced'
import { refreshWeekCopyIfStale } from '@/lib/plan/ruleEngine'
import type { Plan, Session } from '@/types/plan'

/**
 * A `run_analysis` row, as this engine reads one. Declared here with plain types
 * rather than imported from a Supabase generated type, because the engine must
 * not depend on the caller's storage client — the caller maps its query result
 * into this by field name, which is what it already does.
 *
 * Every field is nullable because every one of them genuinely is in production:
 * the columns were added at different times and rows predating them are not
 * backfilled (live-plan policy).
 */
export interface AnalysisRow {
  week_n:               number | null
  session_day:          string | null
  hr_in_zone_pct:       number | null
  actual_load_km:       number | null
  planned_load_km:      number | null
  actual_load_mins:     number | null
  planned_load_mins:    number | null
  ef_trend_pct:         number | null
  pace_score:           number | null
  hr_above_ceiling_pct: number | null
  distance_score:       number | null
}

/** A `session_completions` row, same reasoning as `AnalysisRow`. */
export interface CompletionRow {
  week_n:      number | null
  session_day: string | null
  fatigue_tag: string | null
  skip_reason: string | null
  status:      string | null
}

/** Canonical day order. mon=0 … sun=6, matching `orderedWeekSessions`. */
const DAY_ORDER: Record<string, number> = { mon: 0, tue: 1, wed: 2, thu: 3, fri: 4, sat: 5, sun: 6 }

/**
 * ENGINE-01 — which analysed sessions count as quality for the fitness signal.
 *
 * QUALITY-TYPE-NO-OWNER-01 (Coaching Board 2026-10-24): `isQualitySession`, the training-
 * stimulus question. The time trial is excluded, as it always was here, so the calibration
 * does not move (amendment 2: recalibration owns the time trial, ADR-014).
 */

/** §112 / ENGINE-01 / ENGINE-02 window sizes, moved verbatim with the code that
 *  used them. Pre-existing values; this relocation changes none of them. */
const PRIOR_WEEKS_COUNT        = 4
const RECENT_QUALITY_MAX       = 10
const RECENT_LONG_RUN_MAX      = 4

export type AdjustmentOutcome =
  /** The engine ran and nothing needs changing. The caller still stamps the
   *  check time — the engine HAVING run is the fact that line reports. */
  | { kind: 'none'; advice?: string }   // `advice`: worn out, and told so earlier this week (§112 Am. 6). Not "plan looks good"
  /** A proposed adjustment, resolved: §69 magnitude applied, the prospective plan
   *  built and run past the constitutional layer. */
  | {
      kind: 'adjustment'
      proposed: ProposedAdjustment
      /** §69 / ADR-012. Returned as well as applied so the caller can record it. */
      magnitude: ReshapeMagnitude
      /** The authoritative answer, NOT the builder's `requiresConfirmation` —
       *  which is retained on the proposal type for compatibility and is no
       *  longer the source of truth (RESHAPE-FIX-WAVE3). */
      requiresConfirmation: boolean
      status: 'pending' | 'auto_applied'
      /** The plan with the week's sessions replaced. Built ONCE here and reused
       *  by the caller's save, exactly as the route did — building it twice is
       *  two producers of one decision. */
      updatedPlan: Plan
      /**
       * Error-severity violations THIS RESHAPE IS ANSWERABLE FOR — introduced, or now more
       * numerous than before (§134, `classifyReshapeViolations`). The caller refuses on
       * this and nothing else.
       *
       * 🔴 IT WAS `reshapeErrors` AND IT MEANT EVERY ERROR IN THE PLAN. That is the defect
       * `RESHAPE-SCOPE-TO-CHANGE-01` fixed, and the field is RENAMED rather than quietly
       * redefined: a name that outlives its meaning is how a comment comes to be true only
       * on the day it was written.
       *
       * ⚠️ RETURNED, NEVER ACTED ON. The caller throws in dev/test and records
       * `reshape_invalid` in production, and keeping that here would change the
       * error text a refactor is supposed to leave alone.
       */
      blockingErrors: Violation[]
      /**
       * Breaches the plan already carried, unchanged, which this reshape proceeds over.
       *
       * 🩹 The Coaching Board made recording these a BINDING CONDITION of the ruling
       * (2026-11-03). Tolerating a breach is not fixing it — §93's "declared debt, not an
       * exemption". The caller records them to `ops_events`; repair is
       * `STORED-PLAN-DEBT-REPAIR-01`.
       */
      toleratedErrors: Violation[]
      /** Stamped on the caller's row. The engine's own version, so the caller
       *  does not import `constants` to find it. */
      ruleEngineVersion: string
    }

export interface AdjustmentRequest {
  plan: Plan
  /** The live week, 1-based (`week.n`, not an array index). Resolved by the
   *  caller because it also scopes the caller's own queries. */
  weekN: number
  /** `manual: true` on the body — the runner is polling a review surface, so
   *  §69 forces confirmation regardless of magnitude. */
  isManual: boolean
  /** Count of `pending`/`confirmed`/`auto_applied` rows already in this week.
   *  Enforces `MAX_ADJUSTMENTS_PER_WEEK`. */
  adjustmentsThisWeek: number
  /** `run_analysis`, most recent first, already scoped to the live plan. */
  analyses: readonly AnalysisRow[]
  /** `session_completions` carrying a fatigue tag or a skip reason. */
  completions: readonly CompletionRow[]
  /** Every day of this week the runner has answered (done or skipped), tagged or not. `completions` holds tagged rows only. */
  loggedDays?: readonly string[]
  /** Those of them skipped, reason given or not (`completions` holds only the ones with a reason). */
  skippedDays?: readonly string[]
  /** The runner's moves this week (`session_overrides`). */
  overrides?: readonly SessionOverride[]
  /** The runner's own date, YYYY-MM-DD. Absent: `now`'s UTC date. */
  today?: string
  /** False: `today` is the server's date, and the runner's may be the day before. */
  timezone_known?: boolean
  /** `fetchWeeklyLoad`'s result — the single owner of weekly load (LOG-OFFPLAN-01).
   *  The FETCH is the caller's; what the triggers read off it is the engine's. */
  weeklyLoad: ReadonlyMap<number, WeeklyLoad>
  rpeSignal?: { rpe: number; sessionType: string }
  /** As read off the body. `weekSessionsByDay` is attached here, not by the
   *  caller: it is this engine's own week, and the caller assembling it was one
   *  of the two places the week was hand-rolled (ADJUST-ENGINE-DEAD-01). */
  skipSignal?: { reason: string; sessionType: string; sessionDay: string }
  reorderSignal?: { fromDay: string; toDay: string }
  /** Defaults to the wall clock. Pinnable so a test or a support reproduction can
   *  fix the `quality_downgraded` stamp. */
  now?: string
}

/**
 * The synchronous adjustment path, end to end.
 *
 * Order is preserved EXACTLY as the route ran it, because two orderings are
 * observable: the trigger stack's own priority (owned by `checkAdjustmentTriggers`),
 * and the fact that the prospective plan is built and validated BEFORE the
 * adjustment row is written, so a plan that fails its constitution is visible
 * before anything is persisted (RESHAPE-FIX-WAVE3-PHASE2).
 *
 * Throws only on a genuine fault — including `orderedWeekSessions`' deliberate
 * throw on a malformed week, which the caller must map to 500 exactly as before
 * (ADJUST-ENGINE-DEAD-01: that assertion is the only thing standing between a
 * sparse week and a silently wrong reshape, and must not be relaxed).
 */
export function runAdjustmentEngine(req: AdjustmentRequest): AdjustmentOutcome {
  const { plan, weekN, isManual } = req
  const nowIso = req.now ?? new Date().toISOString()

  const signals = buildAdjustmentSignals(req)
  const whole = checkAdjustmentTriggers(signals)
  const answered: Extract<AdjustmentOutcome, { kind: 'none' }> = fatigueWordsSaid(signals) && assessFatigueWindow(signals.recentFatigueRows ?? []).fires ? { kind: 'none', advice: FATIGUE_WORDS } : { kind: 'none' }
  if (!whole) return answered
  // §112 Am. 2: when the whole easing breaks a rule, the part that does not is offered, in this order. Nothing passes: the
  // whole and its reasons go back, so the caller records why.
  let judged = judgeProposal(plan, weekN, whole, nowIso, signals.settledDays)
  const rampWeek = findWeekByN(plan.weeks, weekN)?.phase === 'base_build'
  // `hold` (§112 Am. 4): the whole cut again, unmarked, with the later long runs held back until the step up is fair.
  const parts = whole.trigger.type === 'fatigue_accumulation'
    ? (rampWeek ? ['smaller', 'without_long'] as const : ['as_set', 'hold', 'swap', 'trim', 'without_long'] as const)
    // A load cut is marked only when it needs to be: a marked week uses up the one resume, and a worn-out week may follow it (§112 Am. 3).
    : whole.trigger.type === 'acute_chronic_high' ? ['resumes', 'without_long'] as const
    // An injury skip is always answered: refused with every cut, it still gets its words (§112 Am. 5).
    : rampWeek ? (isInjurySkip(whole) ? ['without_long', 'words'] as const : [])
    : isInjurySkip(whole) ? ['hold', 'without_long', 'words'] as const
    : whole.trigger.type === 'long_run_shortfall' ? ['hold'] as const : []
  // §112 Am. 6: the next run may not be able to come out (§116's spacing), so the others are asked in turn.
  const choices = whole.trigger.type === 'fatigue_accumulation' ? restDayChoices(signals) : []
  for (const restDay of choices.slice(1)) {
    if (judged.blockingErrors.length === 0) break
    const asked = checkAdjustmentTriggers({ ...signals, restDay })
    const j = asked && judgeProposal(plan, weekN, asked, nowIso, signals.settledDays)
    if (j && j.blockingErrors.length === 0) judged = j
  }
  if (judged.blockingErrors.length > 0) for (const offerPart of parts) {
    const asked = checkAdjustmentTriggers({ ...signals, offerPart: offerPart !== 'hold' ? offerPart : whole.trigger.type === 'fatigue_accumulation' ? 'as_set' : 'whole' })
    if (asked?.trigger.type !== whole.trigger.type) continue
    const part = offerPart === 'hold' ? withHeldLongRuns(plan, weekN, asked, nowIso) : asked
    if (!part) continue
    const j = judgeProposal(plan, weekN, part, nowIso, signals.settledDays)
    if (j.blockingErrors.length === 0) { judged = j; break }
  }
  // Worn out, and every change refused: the advice alone (§112 Am. 6). Null when it was already said this week.
  if (judged.blockingErrors.length > 0) {
    const words = checkAdjustmentTriggers({ ...signals, offerPart: 'words' })
    const j = words?.wordsOnly && judgeProposal(plan, weekN, words, nowIso, signals.settledDays)
    if (j && j.blockingErrors.length === 0) judged = j
  }
  // Refused, and the words are already on every run: answered earlier this week, not a refusal.
  if (judged.blockingErrors.length > 0 && isInjurySkip(whole) && !checkAdjustmentTriggers({ ...signals, offerPart: 'words' })) return { kind: 'none' }
  if (judged.blockingErrors.length > 0 && answered.advice && !['skip_with_reason', 'session_reorder'].includes(whole.trigger.type)) return answered
  const { proposed, updatedPlan, blockingErrors, toleratedErrors } = judged

  // RESHAPE-FIX-WAVE3 / §69 / ADR-012 — magnitude is the single decision point.
  // The builder's own `requiresConfirmation` is NOT consulted: the 2026-06-26
  // incident's tue↔thu swap set it false because no §7 alternation fired, and the
  // swap landed the long run on a Tuesday.
  const magnitude = computeReshapeMagnitude(proposed)
  // Words alone change no run, so there is nothing to confirm, asked for or not.
  const requiresConfirmation = !proposed.wordsOnly && (isManual || magnitude === 'high')
  const status: 'pending' | 'auto_applied' = requiresConfirmation ? 'pending' : 'auto_applied'


  return {
    kind: 'adjustment',
    proposed,
    magnitude,
    requiresConfirmation,
    status,
    updatedPlan,
    blockingErrors,
    toleratedErrors,
    ruleEngineVersion: COACHING_RULE_ENGINE_VERSION,
  }
}

/** §112 Am. 4: the change with its later long runs, and the founder's words for it. Null when there is nothing to hold, or it cannot be done. */
function withHeldLongRuns(plan: Plan, weekN: number, asked: ProposedAdjustment, nowIso: string): ProposedAdjustment | null {
  const cut = applyAdjustmentToPlan(plan, weekN, asked.sessionsAfter, asked.trigger.type, nowIso)
  const laterLongRuns = holdLaterLongRuns(plan, cut, weekN, p => validateStoredPlan(p, weekN), withNoteBesidePrescribed)
  if (!laterLongRuns) return null
  const slower = 'the long runs after it build back up more slowly.'
  const last = findWeekByN(plan.weeks, weekN - 1)
  // Only a worn-out or a too-much week leaves this stamp, so only they are called heavy.
  const secondWeek = Object.values(last?.sessions ?? {}).some(s => !!s?.softened_to)
  const summary = asked.trigger.type === 'long_run_shortfall'
    ? `You've finished about ${asked.trigger.detail.avgCompletionPct}% of your last ${['', 'one', 'two', 'three', 'four'][LONG_RUN_SHORTFALL_CONSECUTIVE]} long runs. This one comes down to match, and the plan builds back from there.`
    : asked.trigger.type === 'fatigue_accumulation' && secondWeek ? `A second heavy week running. This week eases, and ${slower}`
    : `${asked.summary} T${slower.slice(1)}`
  return { ...asked, summary, laterLongRuns }
}

/** One proposal, applied and held to the plan's rules. */
/** Exported for its tests only. */
export function judgeProposal(plan: Plan, weekN: number, proposed: ProposedAdjustment, nowIso: string, settledDays: readonly number[] = []) {
  const updatedPlan = applyAdjustmentToPlan(
    plan, weekN, proposed.sessionsAfter, proposed.trigger?.type, nowIso, proposed.laterLongRuns,
  )
  // 🔴 RESHAPE-VALIDATOR-KIND-01 (2026-11-03) — DISPATCH BY PLAN KIND, and this is the
  // SECOND HALF OF A FIX THAT WAS ONLY EVER APPLIED TO ONE TWIN.
  //
  // This line called `validateReshapedPlan` directly. `validateStoredPlan` exists for
  // exactly that mistake and says so in its own header: it is the single owner of "which
  // constitution applies to this plan's KIND", written on 2026-10-09 because the daily audit
  // was running the race validator over every stored plan — 101 phantom violations on the 2
  // base-build plans then in the fleet. **The daily audit was converted. The adjust path,
  // which is the one a runner actually waits on, was not.**
  //
  // Measured 2026-11-03 against production: 3 stored plans are `plan_kind: 'base_build'`.
  // This path reported 59 / 21 / 41 errors on them; the dispatching owner reports 0 for all
  // three — `validatePlan` skips every `base_build` WEEK and then runs the whole-plan race
  // rules anyway, so it asks a plan with no start line whether it has annotated its prep
  // time. All 3 runners were refused on every adjustment for 121 violations that are not
  // theirs, and §116's real constitution was never applied to their reshape at all.
  //
  // The strictness is unchanged for a race plan: `validateStoredPlan` returns
  // `validateReshapedPlan(plan, weekN)` for that kind, same arguments, same two skipped
  // race-week codes. Only the question asked of a NON-race plan changes.
  // 🔴 RESHAPE-SCOPE-TO-CHANGE-01 / §134 — VALIDATE BOTH PLANS AND DIFF THEM.
  //
  // This used to validate the AFTER plan alone and refuse on anything it found, so one
  // historical defect anywhere froze a runner's adjustments permanently: 18 of 39 live
  // plans, 46% of runners (15 / 38% once `RESHAPE-VALIDATOR-KIND-01` had removed the three
  // judged by the wrong constitution). The reshape was being blamed for defects it neither
  // caused nor could fix.
  //
  // ⚠️ THE SAME VALIDATOR AND THE SAME WEEK SCOPE ON BOTH SIDES, or the diff is between two
  // different questions. `plan` is the stored plan and `updatedPlan` is the prospective
  // one, so the only differences are the ones this reshape authored — including the ones
  // `recordQualityDowngrade` and `refreshWeekCopyIfStale` author on its behalf, which is
  // correct: they are part of the reshape.
  //
  // VERIFIER-DETAIL-CARRIES-VALUE-01: the gate alone decides whether a pre-existing breach got WORSE, because a
  // magnitude finding now carries its value (`reshapeWorsening.test.ts`). The old checker is no longer asked.
  // A rule that could not be evaluated (`v.unverified`) is split like any finding: the same crash before and after is
  // tolerated; one the reshape introduced is refused, whatever the rule's severity, because the reshaped plan could not
  // be checked. A tolerated one is logged with its tag, so the debt list does not read it as a breach.
  const errs = (p: Plan) => validateStoredPlan(p, weekN).filter(v => v.severity === 'error' || v.unverified)
  const { blocking, preexisting } = classifyReshapeViolations(errs(plan), errs(updatedPlan))
  // §112 Am. 2: recorded with the tolerated ones, never swallowed.
  const swapped = proposed.sessionsAfter.some((s, i) => s.type === 'easy' && isQualitySession(proposed.sessionsBefore[i]))
  const codes: readonly string[] = [...(swapped ? SWAP_TO_EASY_NOT_REFUSED_BY : []), ...(isInjurySkip(proposed) ? INJURY_SKIP_NOT_REFUSED_BY : [])]
  // A run already done is a fact, not a prescription: it cannot be shortened, so §9's ratio may not refuse the cut for it.
  const done = (v: Violation) => v.week === weekN && (DONE_RUN_NOT_REFUSED_BY as readonly string[]).includes(v.code) && settledDays.includes(DAY_ORDER[v.day ?? ''])
  // A week without strides (an injury skip dropped them) stays without them: a later change that week is not refused for the
  // same gap. A week that has some is judged as before, wherever the change puts them.
  const strideless = (p: Plan) => !Object.values(findWeekByN(p.weeks, weekN)?.sessions ?? {}).some(s => s && carriesStrides(s as Session))
  const noneStill = strideless(plan) && strideless(updatedPlan)
  const stillNone = (v: Violation) => noneStill && v.week === weekN && (INJURY_SKIP_NOT_REFUSED_BY as readonly string[]).includes(v.code)
  const waived = (v: Violation) => !v.unverified && (codes.includes(v.code) || done(v) || stillNone(v))
  return { proposed, updatedPlan, blockingErrors: blocking.filter(v => !waived(v)), toleratedErrors: [...preexisting, ...blocking.filter(waived)] }
}

/**
 * Supabase rows → `AdjustmentCheckInput`.
 *
 * 🔴 THIS IS THE HALF THAT WAS ONLY EVER GATED BY GREPPING A ROUTE. Two separate
 * test files assert properties of this mapping by reading `app/api/adjust-plan/route.ts`
 * as text, and `planAdjustment.test.ts` explains why in its own comment: *"the ROUTE
 * is where the axes are assembled, and the original defect lived there."* True of a
 * Next handler. Not true of the problem — this is a function of its arguments.
 *
 * ⚠️ IT IS ALSO WHERE SEVERAL COACHING PRINCIPLES ARE IMPLEMENTED, which is the
 * argument for it being the engine's rather than the caller's: §66 Amendment 1's
 * two-axis comparability rule, §112's completions window, TRIGGER-AUDIT-01's
 * directional HR column and ENGINE-01's quality set all live in these filters. The
 * ownership map's seam rule settles it — **coaching owns the meaning.**
 *
 * ⚠️ EXPORTED DELIBERATELY, AND NOT MERELY FOR TESTS. *"What would you read off my
 * rows?"* is a question an external consumer of a hosted engine has to be able to
 * ask, and it is the only honest way to gate the mapping: a test that hopes a
 * trigger fires is at the mercy of `MAX_ADJUSTMENTS_PER_WEEK` and taper protection,
 * neither of which is what it means to be asserting.
 */
export function buildAdjustmentSignals(req: AdjustmentRequest): AdjustmentCheckInput {
  const { plan, weekN, analyses, completions, weeklyLoad } = req
  // ADJUST-WEEK-COORD-01 — looked up by `n`, the same key `applyAdjustmentToPlan` writes. This
  // read `plan.weeks[weekN - 1]`, so on a foundation plan the signals and the write named two
  // different weeks.
  const week = findWeekByN(plan.weeks, weekN)

  // Resolve the current training phase from plan.phases (R23+ plans only).
  const currentPhase = plan.phases
    ? plan.phases.find(p => p.start_week <= weekN && weekN <= p.end_week)?.name
    : undefined

  const chronological = <T extends { week_n: number | null; session_day: string | null }>(rows: readonly T[]): T[] =>
    rows.slice().sort((a, b) => {
      if (a.week_n !== b.week_n) return (a.week_n ?? 0) - (b.week_n ?? 0)
      return (DAY_ORDER[a.session_day ?? ''] ?? 99) - (DAY_ORDER[b.session_day ?? ''] ?? 99)
    })

  // `recentFatigueTags` is kept only for callers not yet migrated (@deprecated on
  // the input type); §112 reads `recentFatigueRows`, which can see a skip.
  const ordered = chronological(completions)
  const recentFatigueTags = ordered.map(c => c.fatigue_tag as string)
  const recentFatigueRows = ordered.map(c => ({
    fatigue_tag: c.fatigue_tag ?? null,
    skip_reason: c.skip_reason ?? null,
  }))

  // 🔴 §12 Amendment 2 (`ADJUST-SESSIONDAY-PREFIX-01`, Coaching Board 2026-10-15) —
  // THIS WEEK'S ANALYSES ARE SELECTED ON `week_n`, NEVER ON A `session_day` PREFIX.
  //
  // This line read `(a.session_day ?? '').startsWith(`week_${weekN}_`)`, and it matched
  // NOTHING. Measured in production: **154 `run_analysis` rows, ZERO carry the prefix**,
  // every one is a bare day key (`mon`, `tue`, …), and the oldest surviving row
  // (2026-04-28) is already bare. 120 of them carry `hr_in_zone_pct`.
  //
  // So `hrInZoneData` was ALWAYS EMPTY and `efTrendPct` ALWAYS NULL for every real
  // runner, and §12's drift detector had no input at all. Nothing failed: the writer's
  // format changed, `.startsWith()` returned false, and a trigger quietly stopped
  // having data.
  //
  // 🔑 THE CONTRADICTION WAS THREE LINES APART IN THIS FILE. `chronological()` above
  // and the session lookup below both read `session_day` as a BARE DAY; only this line
  // expected a prefix, and it was the one feeding two triggers. Two of three readers
  // agreed with production.
  //
  // ⚠️ `week_n` is the right axis and is populated: **88 of 88 live rows**, 78 of them
  // with HR. `app/api/analyse-run/route.ts` still strips a `week_${n}_` prefix on write,
  // which is a silent no-op now that every producer sends a bare day
  // (`autoAnalyse.ts`, `DashboardClient.tsx`) — that strip is harmless and is left alone
  // deliberately, because removing it would reject any historical row that still has one.
  const thisWeekAnalyses = analyses.filter(a => a.week_n === weekN)
  // As planned, not as cut: distance already run must not read as extra because the week was then made shorter.
  const plannedKm = week?.eased_from?.km ?? week?.weekly_km ?? 0

  // ⚠️ A FETCH FAILURE MUST NOT READ AS "THE RUNNER DID NOTHING" — that is §68
  // Am.1's failure exactly. The caller refuses to answer at all rather than
  // handing in an empty map, so `EMPTY_LOAD` here only ever covers a week with no
  // logged runs, which genuinely is zero load.
  const thisWeek = weeklyLoad.get(weekN) ?? EMPTY_LOAD
  const priorWeeksKm = priorWeeks(weeklyLoad, weekN, PRIOR_WEEKS_COUNT)

  const hrInZoneData = thisWeekAnalyses.map(a => ({
    hrInZonePct: a.hr_in_zone_pct ?? null,
    // TRIGGER-AUDIT-01 — the DIRECTIONAL column. §12 prescribes a cap, so only
    // time ABOVE it is drift.
    aboveCeilingPct: a.hr_above_ceiling_pct ?? null,
    actualLoadKm: a.actual_load_km ?? null,
  }))

  const efTrendValues = thisWeekAnalyses
    .map(a => a.ef_trend_pct)
    .filter((v): v is number => v !== null && v !== undefined)
  const efTrendPct = efTrendValues.length
    ? efTrendValues.reduce((s, v) => s + v, 0) / efTrendValues.length
    : null

  // ADJUST-ENGINE-DEAD-01 — `orderedWeekSessions` is the single owner and
  // materialises an absent day as an explicit rest session (§64 / GEN-FIX-09:
  // the two representations are equally valid, so the conversion is lossless).
  // The route used to hand in `?? null` and `checkAdjustmentTriggers` throws on a
  // null slot, which killed the engine for 31 of 31 live plans for 104 days.
  const currentWeekSessions = orderedWeekSessions(
    week as unknown as { sessions: Record<string, never> },
  ) as unknown as Session[]

  // SKIP-MAKEUP-DAY-01 — what the make-up may not ignore: the runner's blocked days, and which of this week's days
  // have already passed (from the week's own Monday and the request's clock, the date part only).
  const weekStart = String((week as unknown as { date?: string } | undefined)?.date ?? '').slice(0, 10)
  const todayIso = (req.now ?? new Date().toISOString()).slice(0, 10)
  const dayIdxOf = (iso: string) => weekStart
    ? Math.max(0, Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${weekStart}T00:00:00Z`)) / 864e5))
    : 0
  const earliestDayIdx = dayIdxOf(todayIso)
  const todayIdx = dayIdxOf(req.today ?? todayIso)
  // Logged, not "before today": a session moved to later in the week keeps its original day here, and is still to run.
  const settledDays = [...[...analyses, ...completions].filter(r => r.week_n === weekN).map(r => r.session_day), ...(req.loggedDays ?? [])]
    .map(d => DAY_ORDER[d ?? '']).filter(i => i != null)
  const blockedDays = ((plan.meta as unknown as { generator_input?: { days_cannot_train?: string[] } } | undefined)?.generator_input?.days_cannot_train ?? [])
  const skipSignal = req.skipSignal
    ? { ...req.skipSignal, weekSessionsByDay: (week?.sessions ?? {}) as Record<string, Session | undefined | null>,
        blockedDays, earliestDayIdx }
    : undefined

  const sessionFor = (a: AnalysisRow): Session | undefined => {
    const w = plan.weeks.find(pw => pw.n === a.week_n)
    return (w?.sessions as Record<string, Session | undefined> | undefined)?.[a.session_day ?? '']
  }

  // ENGINE-01 — fitness signal. Only rows carrying a pace score (VDOT-based
  // plans), cross-referenced against the plan to establish the session type.
  const recentQualityAnalyses = analyses
    .filter(a => {
      if (a.pace_score === null || a.pace_score === undefined) return false
      const s = sessionFor(a)
      return isQualitySession(s)
    })
    .slice(0, RECENT_QUALITY_MAX)
    .map(a => ({
      paceScore: a.pace_score as number,
      hrAboveCeilingPct: a.hr_above_ceiling_pct,
      weekN: a.week_n as number,
    }))

  // ENGINE-02 — long-run shortfall.
  //
  // §66 Amendment 1 — BOTH axes are passed and `shortfallAxis` picks the one the
  // session is anchored on. The filter used to require `actual_load_km`, which a
  // duration-anchored analysis can legitimately carry; what it could never carry
  // was a PLANNED km, so the trigger dropped it downstream. A row qualifies if it
  // can be compared on EITHER axis.
  const recentLongRunAnalyses = analyses
    .filter(a => {
      const comparableOnDistance = a.actual_load_km != null && a.planned_load_km != null
      const comparableOnTime     = a.actual_load_mins != null && a.planned_load_mins != null
      if (!comparableOnDistance && !comparableOnTime) return false
      const s = sessionFor(a)
      return !!s && isLongRun(s)
    })
    .slice(0, RECENT_LONG_RUN_MAX)
    .map(a => {
      const s = sessionFor(a)
      return {
        actualKm: a.actual_load_km ?? null,
        // Read from the STORED analysis rather than re-derived from the plan. The
        // plan can be reshaped after the run; the analysis records what the session
        // prescribed on the day, which is what the runner was measured against.
        // Falls back to the plan for rows written before the columns existed (not
        // backfilled — live-plan policy).
        plannedKm:   a.planned_load_km ?? (s?.distance_km ?? null),
        actualMins:  a.actual_load_mins ?? null,
        plannedMins: a.planned_load_mins ?? (s?.duration_mins ?? null),
        weekN:       a.week_n as number,
      }
    })

  return {
    currentWeekN:  weekN,
    // ADJUST-WEEK-COORD-01 — the final week's KEY, not the array length: `guardCheck` reads
    // `totalWeeks - currentWeekN` as weeks remaining, and on a foundation plan the length is
    // larger than the last `n` by the foundation block, which disarmed taper protection.
    totalWeeks:    lastWeekN(plan.weeks),
    // ADJUST-WEEK-COORD-01 — the fitness gate counts weeks TRAINED, which the position always
    // measured correctly; keeping it here is what keeps the fix a coordinate change only.
    weeksIntoPlan: weekIndexOfN(plan.weeks, weekN) + 1,
    currentWeekSessions,
    plan,
    settledDays,
    skippedDays: [...completions.filter(c => c.week_n === weekN && c.status === 'skipped').map(c => c.session_day), ...(req.skippedDays ?? [])].map(d => DAY_ORDER[d ?? '']).filter(i => i != null),
    dayOf: week && req.overrides?.length ? effectiveDayIndexes(week, req.overrides) : undefined,
    todayIdx,
    // The week comes from the server's date, which can be a day behind the runner's; an unknown timezone can be a day ahead.
    openFromIdx: Math.min(todayIdx - (req.timezone_known === false ? 1 : 0), Math.max(6, earliestDayIdx)),
    injurySkipThisWeek: completions.some(c => c.week_n === weekN && c.skip_reason === 'Injury / illness'),
    linkedKm:      thisWeek.linkedKm,
    offPlanKm:     thisWeek.offPlanKm,
    plannedKm,
    priorWeeksKm,
    hrInZoneData,
    efTrendPct,
    adjustmentsThisWeek: req.adjustmentsThisWeek,
    currentPhase,
    recentFatigueTags,
    recentFatigueRows,
    rpeSignal: req.rpeSignal,
    skipSignal,
    reorderSignal: req.reorderSignal,
    recentQualityAnalyses,
    recentLongRunAnalyses,
  }
}

/**
 * The prospective plan: the week's sessions replaced, the intentional downgrade
 * recorded, the week's copy re-derived if the reshape falsified it.
 *
 * Moved verbatim from `app/api/adjust-plan/route.ts`. It mutates `plan.weeks`,
 * which makes it the kind of thing ADR-020 insists has exactly one owner — and it
 * had one, in a route handler, where nothing could call it.
 */
/** Exported for its tests only; `runAdjustmentEngine` is the caller. */
export function applyAdjustmentToPlan(
  plan: Plan,
  weekN: number,
  sessionsAfter: Session[],
  triggerType: string | undefined,
  nowIso: string,
  laterLongRuns: readonly LaterLongRun[] = [],
): Plan {
  const updated = JSON.parse(JSON.stringify(plan)) as Plan
  // ADJUST-WEEK-COORD-01 — the SAME owner as the read in `buildAdjustmentSignals`, so the week
  // read and the week written cannot be two answers to one key.
  const week = findWeekByN(updated.weeks, weekN)
  if (!week) return updated

  const before = weekBefore(week)
  const days = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
  days.forEach((day, idx) => {
    if (sessionsAfter[idx]) {
      week.sessions[day] = sessionsAfter[idx]
    }
  })

  writeLaterLongRuns(updated, laterLongRuns, 'apply', nowIso)
  settleReshapedWeek(updated, weekN, triggerType, nowIso, before)
  return updated
}

export const holdsQuality = (week: Pick<Plan['weeks'][number], 'sessions'>): boolean =>
  Object.values(week.sessions).some(s => isQualitySession(s as Session | undefined))

/** What a week held before its sessions were rewritten. Read it first: the follow-up below needs both sides. */
export interface WeekBefore { heldQuality: boolean; runKm: number; longestKm: number }
export function weekBefore(week: Pick<Plan['weeks'][number], 'sessions'>): WeekBefore {
  const kms = Object.values(week.sessions).filter((s): s is Session => !!s && s.type !== 'rest' && s.type !== 'cross-train' && s.type !== 'strength')
    .map(s => sessionKmSelfPaced(s) ?? 0)
  return { heldQuality: holdsQuality(week), runKm: kms.reduce((a, k) => a + k, 0), longestKm: Math.max(0, ...kms) }
}

/**
 * §116 Am. 17 — a build-up week states what its runs place. A cut lowers the total by what it removed; an undo works it out from
 * the runs now in the week and the planned figures recorded at the first change, so the order of undoing does not matter. A
 * make-up run raises nothing: it sits beside the skipped one it replaces. A week with no record was cut before totals moved, so
 * its undo leaves the total alone.
 */
function restateRampWeek(week: Plan['weeks'][number], triggerType: string | undefined, before: WeekBefore, undone: boolean): void {
  if (week.phase !== 'base_build') return
  const runKm = weekBefore(week).runKm, moved = runKm - before.runKm
  if (Math.abs(moved) <= 0.01 || (!week.eased_from && undone)) return
  const from = week.eased_from ?? { km: week.weekly_km, run_km: before.runKm, longest_km: before.longestKm, why: [] }
  const why = [...from.why]
  if (undone && moved > 0 && why.includes(triggerType ?? '')) why.splice(why.indexOf(triggerType ?? ''), 1)
  if (!undone && moved < 0) why.push(triggerType ?? 'unknown')
  week.weekly_km = Math.round((undone ? Math.min(from.km, from.km + runKm - from.run_km) : week.weekly_km + Math.min(moved, 0)) * 10) / 10
  // Undone: the runs decide. All back, and no cut stands; still short (an older cut written back), and one does.
  const standing = runKm < from.run_km - 0.01
  week.eased_from = { ...from, why: !undone ? why : Math.abs(runKm - from.run_km) <= 0.01 ? [] : standing && !why.length ? ['unknown'] : why }
}

/**
 * Everything a reshape changes beyond the sessions themselves. Run on the prospective plan that is checked AND on the plan
 * a runner's confirm saves (`adapt`'s `proposal_answered`): confirm used to write the sessions alone, so the saved plan was
 * not the one that passed the check, and the week kept promising the session it had lost. Mutates `plan`.
 * `before`: `weekBefore` of the week, so only a change that removed a quality session, or distance, is stamped.
 */
export function settleReshapedWeek(plan: Plan, weekN: number, triggerType: string | undefined, nowIso: string, before: WeekBefore, undone = false): void {
  const week = findWeekByN(plan.weeks, weekN)
  if (!week) return
  restateRampWeek(week, triggerType, before, undone)
  // GEN-FIX-10 — record an intentional intensity downgrade before validating, so
  // the invariant can distinguish it from a generator defect.
  if (before.heldQuality && !undone) recordQualityDowngrade(week, triggerType, nowIso)

  // §27 — a reshape can remove the very session the week's copy promises (the AEF
  // downgrade swaps quality to easy). Re-derive the copy when, and only when, it
  // has become false; enriched copy is a paid deliverable and must not be
  // blanket-reverted to rule-engine strings.
  refreshWeekCopyIfStale(plan, weekN)

  // §32 Am. 1 — the reshape is a producer too. Trimming a week can make the next one rise past the ramp, and the offer
  // must not then sit on it (code review, 2026-12-07). Read from the ramp checks' verdict on THIS plan, as generation
  // and compose do; `plan` is a deep copy, so the stored plan the caller diffs against is untouched.
  if (plan.weeks.some(w => !!w.tune_up_callout)) placeTuneUpClearOfRamp(plan, validateStoredPlan(plan))
  // REENTRY-CUT-NOTE-FOLLOWUPS-01: a downgrade can move the first quality session off threshold, which makes the
  // re-entry note's "leads with tempo and threshold" false. The same cut generation applies, re-run on the result.
  reconcileReentryNote(plan)
}

/** Are the week's label and theme the engine's own words for the sessions it holds now? Asked before an undo writes the days. */
export function weekWordsAreEngines(plan: Plan, weekN: number): boolean {
  const words = (p: Plan) => { const w = findWeekByN(p.weeks, weekN); return `${w?.label}|${w?.theme}` }
  const rewritten = structuredClone(plan)
  return refreshWeekCopyIfStale(rewritten, weekN, true) && words(rewritten) === words(plan)
}

/**
 * An applied change undone, with its days already back. Re-derived from the plan as it is now, not restored from a copy
 * taken earlier: another change may have landed since. `engineWords`: `weekWordsAreEngines` before the days went back, so
 * words the change never touched, a coach-written week included, are left alone. A re-entry note cut on confirm stays cut:
 * what is left of it is still true.
 */
export function unsettleReshapedWeek(plan: Plan, weekN: number, triggerType: string, nowIso: string, before: WeekBefore, engineWords: boolean): void {
  const week = findWeekByN(plan.weeks, weekN)
  if (!week) return
  if (!before.heldQuality && holdsQuality(week)) {
    delete week.quality_downgraded
    if (engineWords) refreshWeekCopyIfStale(plan, weekN, true)
  }
  settleReshapedWeek(plan, weekN, triggerType, nowIso, before, true)
}

/**
 * Does the model's prose contradict what the engine actually changed?
 *
 * 🔴 THE ENGINE'S, NOT THE AI LAYER'S, and the distinction is the whole reason
 * this function exists rather than two imports in a route. RESHAPE-FIX-WAVE2A:
 * the 2026-06-26 incident shipped a summary reading *"the 24km run stays intact"*
 * when the 24 km run had moved. Anti-confabulation rules in the prompt did not
 * catch it. The check is against the DIFF, and the engine is the only thing that
 * holds the diff.
 *
 * ⚠️ THE CALLER STILL OWNS THE FALLBACK. On `ok: false` it keeps the rule-engine
 * summary silently (ADR-006) and logs `reason` so prompt drift surfaces. This
 * function never decides what the runner reads; it decides whether the model
 * earned the right to.
 */
export function acceptAiSummary(
  proposed: ProposedAdjustment,
  summary: string,
): { ok: true } | { ok: false; reason: string } {
  const diff = computeSessionDiff(proposed.sessionsBefore, proposed.sessionsAfter)
  if (proposed.laterLongRuns?.length && claimsLaterWeeksUnchanged(summary)) return { ok: false, reason: 'claims later weeks are unchanged, but this holds later long runs back' }
  const v = validateSummaryAgainstDiff(summary, diff)
  return v.ok ? { ok: true } : { ok: false, reason: v.reason }
}
