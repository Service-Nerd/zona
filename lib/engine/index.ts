/**
 * ADR-027 B7 step 2 — THE ENGINE'S PUBLIC API, STATED ONCE, WHERE A GATE CAN READ IT.
 *
 * 🎯 WHY THIS FILE EXISTS. B7's exit is *"app, website and scripts all call the API; there are no
 * direct engine imports (gated)"*. That names a destination, and the distance to it is **hundreds
 * of deep imports across hundreds of consumer files**.
 *
 * ⚠️ NO FIGURE IS WRITTEN HERE ON PURPOSE. **Read it from
 * `npx vitest run lib/plan/engineConsumerSurface.test.ts`.** The first draft of this line said
 * "937 deep imports" in the same commit that set the baseline to 936, and then the brick moved it
 * to 935 before the commit landed — a number stale inside its own diff, twice. ADR-027 § B7 gives
 * the same instruction about its own figures for the same reason. `ENGINE-ENTRY-01`'s framing is
 * the
 * cost: *"extract today and all 18 become public API."* Every deep import is a module that becomes
 * public API the moment the engine is extracted. **This file is the answer to "which ones are?"**
 *
 * ⚠️ IT IS NOT THE EXTRACTION AND IT MOVES NOTHING. It states the API so that step 3's move is a
 * rename and step 4's boundary arm has something to point at, per area.
 *
 * ── WHAT IS IN IT, AND WHY IT IS NOT A JUDGEMENT CALL ──────────────────────────────────────────
 *
 * 📐 THE VALUE EXPORTS ARE DERIVED FROM DEMAND, MEASURED 2026-12-03, not chosen: every symbol any
 * consumer actually imports from the three declared doors (`lib/plan/engine`,
 * `lib/coaching/adjustmentEngine`, `lib/plan/foundationCompose`) — **9 values**, across `app/api`,
 * `app/other`, `lib/other` and `scripts`. Nothing is here because it looked like API.
 *
 * 🔴 AND THAT SWEEP MISSED ONE, WHICH IS WORTH MORE THAN THE LIST. It matched
 * `from '(@/)?lib/coaching/adjustmentEngine'` — the ALIAS form — while
 * `scripts/backtest-adjustment-triggers.ts` writes `../lib/coaching/adjustmentEngine`, so
 * `buildAdjustmentSignals` read as demanded by nobody and was left out. **That is
 * `ENGINE-SURFACE-RELATIVE-BLIND-01` exactly** — an alias-only regex, which hid 45% of the
 * engine's consumer surface when it was recorded two days earlier — repeated inside the very
 * measurement I used to call this list *derived* rather than chosen. Caught by code review.
 *
 * ⚠️ THE REQUEST/OUTCOME TYPES ARE THE ONE DELIBERATE ADDITION, and it is a judgement with a
 * reason: `EngineRequest` and `AdjustmentRequest` are imported by nobody today, because callers
 * build the object inline. A function's own argument and return types are part of its signature,
 * and a caller that cannot name them loses checking at exactly the boundary this file exists to
 * define. Types are erased, so this costs nothing at runtime.
 *
 * ── WHAT IS DELIBERATELY NOT IN IT ────────────────────────────────────────────────────────────
 *
 * 🔴 `fetchWeeklyLoad` — IT IS A DATABASE READ AND THE ENGINE DOES NOT OWN ONE. All three paid
 *    routes import it and pass the result IN; `adjust-plan`'s own comment already says *"the FETCH
 *    is the caller's"*. `ENGINE-DB-REACH-STRUCTURAL-01` tracks it. **An index that exported this
 *    would publish persistence as engine API** — the thing that item was filed to prevent.
 * 🔴 `canGenerateDistance` / `isFeatureAllowed` (`lib/featureAccess`, and `lib/plan/canUseFeature`
 *    when this was written) — ✅ **they LEFT the engine on 2026-12-03 with
 *    `ENGINE-TIER-GATE-PLACEMENT-01`, so this exclusion is now a fact about the tree rather than
 *    a decision this file enforces.** Kept because the reason is the same one:  tier policy, which
 *    ADR-003 puts at the route boundary: *"the API route is the auth boundary"*. The engine takes a
 *    `tier` and does not decide what a tier buys.
 * 🔴 `validatePlan` — `lib/plan/engine` re-exports it, and no consumer imports it from there.
 *    `runEngine` already runs it on its own output; a caller does not need to re-validate what the
 *    engine validated, and publishing it invites a second opinion about the constitution.
 * 🔴 **`lib/plan` (the barrel) — ADR-027 § B7 decision 4 rules this out in as many words:** it owns
 *    persistence and imports `@supabase/supabase-js`, so it *"stays in the app as the writer it
 *    is"*. `getCurrentWeekN` and `savePlanForUser` reach `adjust-plan` through it and stay there.
 *
 * ── SINCE B7 STEP 4 (ADR027-B7-DOORS, 2026-12-05) ─────────────────────────────────────────────
 *
 * This file is the SERVER DOOR and `./client.ts` the browser one. Below the marker near the end, every
 * other name the app's server code imports, derived from those imports; `doors.test.ts` holds the
 * rest: no product file imports an engine module except a door, and every name below the marker (and
 * every name in `./client.ts`) has an importer.
 * The closure figures this header once quoted (120 modules, one table reader) are superseded; the
 * closure now reads no table, gated in `engineIndex.test.ts`. The barrel's cold-start cost is paid
 * by `next.config.js` marking both doors `sideEffects: false`; the figures are in
 * `docs/contracts/engine.md`.
 *
 * ⚠️ **SERVER ONLY.** This is a barrel over the whole engine, so one `'use client'` file reaching
 * it drags `ruleEngine`, `invariants` and the zod schema into a browser bundle — measured at
 * **110 kB → 249 kB** when `PlanCalendar` imported the `@/lib/plan` barrel. It is named in
 * `BUNDLE-BOUNDARY-01`'s `BANNED`, which can only enforce it because `BUNDLE-BOUNDARY-INERT-01`
 * repaired that gate the day before this shipped: four of its five rules could not fire.
 */

// ── L1–L5: generation (the door `ENGINE-ENTRY-01` paid down, 18 → 3 modules on generate-plan) ──
export { runEngine, evaluateCheckpoint, isBaseBuildPlan, spacingOpts } from '@/lib/plan/engine'
export type {
  EngineRequest,
  EngineOutcome,
  EngineTelemetry,
  CheckpointOutcome,
  CheckpointChoice,
} from '@/lib/plan/engine'

// ── Adjustment (the door `ADJUST-ENGINE-ENTRY-01` paid down, 14 → 5) ──
// `runAdjustmentEngine` left this list with ADR027-B4B-ADAPT: adjust-plan, its only consumer, reaches it through `adapt`.
export { acceptAiSummary, changesSessions, buildAdjustmentSignals } from '@/lib/coaching/adjustmentEngine'
export type {
  AdjustmentRequest,
  AdjustmentOutcome,
  AnalysisRow,
  CompletionRow,
} from '@/lib/coaching/adjustmentEngine'

// ── ADR-016's canonical plan READ MODEL: which week, which session, which date ──
//
// 📐 Added 2026-12-03 by B7 step 4's first ruling. **12 of the module's 14 exports are demanded
// outside the engine** (`app/api` 7 routes, the browser, `scripts`, `lib/*`), measured in both
// import spellings. Every one is a pure function of `Plan['weeks']` and a date: no I/O, no tier,
// no clock of its own. ADR-016 already made this module the canonical resolver — *"the canonical
// 'real session on calendar date D?' resolver"* — so stating it as API is recording a decision
// already taken rather than making a new one.
//
// 🔻 `isDateBeforePlan` and `isDatePastWeek` were not demanded on 2026-12-03 and are not in this
// block. Since ADR027-B7-DOORS they are: `isDateBeforePlan` (weekly-report, send-daily) in the demand
// section below, `isDatePastWeek` (DashboardClient) in the browser door.
//
// ⚠️ **CONSUMERS ARE DELIBERATELY NOT REPOINTED IN THIS BRICK**, and the reason is a cost measured
// the same day: `audit-docs.sh` holds *touch a route, touch its contract* with no exemption, so
// repointing 7 routes that CANNOT yet flip would oblige 7 contract notes for no boundary gain, and
// then another 7 when they do flip. **A route gets touched once — when its whole set is covered.**
// 📐 **26 `app/api` files import the engine deeply and 8 are exactly one ruling away** — read it
// from `npm run engine:step4`, never from here. ⚠️ This line published **10** on 2026-12-03 and
// again on 2026-12-04 and that figure does not reproduce (13 at both those states, by two agreeing
// derivations), which is why the measurement is a committed script now. This export was a step
// toward those sets rather than a flip of its own: `getCurrentWeekN` reached `adjust-plan` through
// the `@/lib/plan` barrel for one more day before `ADR027-B7-LEDGER-OUT` took it from this door.
export {
  parseLocalDate, getCurrentWeek, getCurrentWeekIndex, weekNAt, getCurrentWeekN,
  getCurrentWeekOrdinal, lastWeekN, weekIndexOfN, getWeekIndexForDate, findWeekByN,
  getSessionsForDate, dayKeyForDate,
} from '@/lib/plan/weekResolution'

// ── ADR-012's write-back: an accepted or reverted adjustment, applied to a plan week ──
//
// 📐 Added 2026-12-04 by `ADR027-B7-ADJUST-DAYS-API`. **The FUNCTION is demanded outside the
// engine and by nobody inside it** — `confirm-adjustment` and `revert-adjustment`, one symbol
// each.
//
// ⚠️ `ApplyResult` IS NOT DEMANDED BY ANYONE, and saying otherwise was a false claim code
// review caught in this comment's first draft. It is here on the ground the header already
// states for `EngineRequest` and `AdjustmentRequest`: *a function's own argument and return
// types are part of its signature, and a caller that cannot name them loses checking at exactly
// the boundary this file exists to define.* Types are erased, so it costs nothing at runtime.
// ⚠️ A type export is invisible to `engineIndex`'s allowlist arm (`import * as INDEX` sees
// value exports only) and to `check:unused` (module-scoped), so nothing will tell you if it goes
// unread — which is the reason to be exact about why it is here rather than to call it demand.
//
// 🔑 IT IS ENGINE, WHICH THE LAST THREE RULINGS WERE NOT. `fetchWeeklyLoad` was a database
// read, the tier gates were route policy and `getInternalBaseUrl` was the app's own hostname;
// each left. This one owns *"write an adjustment's sessions back into the plan week"*, refuses a
// malformed row rather than guessing at it, and exists because of a coaching-correctness defect:
// `READINESS-WRONG-DAY-01` found both routes doing a positional seven-day write, so accepting a
// one-session recovery ease wrote it onto MONDAY and left today hard. **So it is published, not
// moved.**
//
// ⚠️ AND IT IS NOT THE ADR-020 MUTATOR, which is the confusion worth heading off here.
// `INV-PLAN-SINGLE-CONSTRUCTION` forbids any surface to *"append, prepend, or mutate
// `plan.weeks`"* post-generation and names `composePlanWithFoundation` below as the sole
// exception. This writes into `week.sessions` of a week that already exists — a different object
// and a different operation — and its signature says so: it takes `Pick<Week, 'sessions'>` and
// **cannot reach a plan at all.** Publishing a mutator is itself settled ground, by the export
// directly below: the index already exports ADR-020's own owner.
// 🔻 REMOVED 2026-12-05 (ADR027-B4B-ADAPT): confirm- and revert-adjustment, its only consumers, now raise
// `proposal_answered` and `adapt` applies the days. The export list is derived from demand, and demand went to 0.

// ── The session type of a COMPLETION: the plan-JSON join, not a column ──
//
// 📐 Added 2026-12-04 by `ADR027-B7-COMPLETION-TYPE-API`. One demanded symbol, one consumer
// — `race-readiness`, which is the only non-test importer the module has ever had.
//
// 🔑 IT IS ENGINE, AND THE MODULE'S OWN HEADER SAYS WHY: `coachingSessionType` is the single
// owner of what a session's type IS (INV-CLASS — never a label substring, which the enricher
// rewrites, D-17), and this is the read-side join onto it. `AI-COMPLETION-COLUMN-01` ruled that the
// type *"is not a column and should not become one: it lives in the plan JSON, where the engine put
// it"*, so the join walks `plan.weeks[n].sessions[day]` — plan-schema traversal, which is engine
// knowledge by construction. **Moving the join into the app would push plan-JSON addressing OUT of
// the engine, which is the opposite of what B7 is for.**
//
// ⚠️ `CompletionLike` IS DELIBERATELY NOT EXPORTED HERE, which is the opposite call from
// `ApplyResult` above and for a stated reason: it is a generic CONSTRAINT, not the function's
// argument or return type, so a caller passing its own row type never needs to name it. The rule
// the header states is that a function's own argument and return types are part of its signature;
// a bound on a type parameter is not.
export { withSessionType } from '@/lib/coaching/completionSessionType'

// ── ADR-020: the single owner of `plan.weeks` mutation after generation ──
export { composePlanWithFoundation } from '@/lib/plan/foundationCompose'
// ADR-027 B3 exit (2026-12-04): THE GATE, the one judgement of a plan. Demanded by `validateMarketingPlan`, which judges
// a published plan exactly as its producer did. ⚠️ Not `validatePlan`, which stays forbidden below: the old checker is
// being retired, and publishing it would give a consumer a second answer to "is this plan right?". `planAsOf`, the date
// the gate judges a plan as of, is demanded by plan-audit's count of plans that have none (ADR-027 B8).
export { gateViolations, planAsOf, gateRuleIds } from './gate'

// ── ADR-027 B4b (ARCH-ENG-012): the SECOND entry. `runEngine` creates a plan, `adapt` changes one. ──
export { adapt } from './adapt'
export type { AdaptEvent, AdaptOutcomes, AdaptKind, ProposalAnsweredOutcome } from './adapt'
// ARCH-ENG-012 `create`: the maintenance handoff (B4b), and its trigger checks alone so the route refuses before
// its reads. maintenance-block is the one consumer of both.
export { createMaintenancePlan, maintenanceHandoffBlocked } from './maintenanceHandoff'
export type { MaintenanceHandoffInput, MaintenanceHandoff } from './maintenanceHandoff'
export type { ComposePlanWithFoundationResult } from '@/lib/plan/foundationCompose'

// ── The v2 contracts (ADR-027 B1). Type-only: erased at compile time, so these drag nothing. ──
export type { RunnerFacts, ObservedAggregates, ResolvedAsOf, SettingsFacts } from './contracts/facts'
export type {
  RunnerProfile,
  DayCapacity,
  WeekCapacity,
  DayKey,
  Fact,
  FactSource,
  IsoDate,
} from './contracts/profile'
export type { Decision, Lever } from './contracts/decision'
export type { Rule, RuleId } from './contracts/rule'
export type { RunEventName } from './contracts/events'
export type { RunUnmatchedReason } from './contracts/runOutcome'
export type { TriggerType } from './contracts/triggers'

// ── B7 step 4 (ADR027-B7-DOORS, 2026-12-05): what the app's server code imports ──────────────────
// Derived from the server-side consumers' imports, grouped by declaring module, sorted.
// `lib/engine/doors.test.ts` fails if a name below has no importer, or a product file deep-imports
// the engine. Client-reachable files use `lib/engine/client.ts` instead.
export { FATIGUE_TAGS, isFatigueTag, SKIP_REASONS } from '@/lib/coaching/completionVocab'
export {
  ADJUST_ON_RPE_AT_LEAST,
  COACHING_RULE_ENGINE_VERSION,
  COHORT_SIMILARITY,
  DUPLICATE_ACTIVITY,
  EF_BASELINE_WINDOW,
  EF_DECLINE_THRESHOLD_PCT,
  FATIGUE_HIGH_TAGS,
  HR_DRIFT_SETTLING_MINS,
  LIMITER,
  READINESS,
  REFRAME_RISK,
  REFRAME_TIER,
  RUN_HR_PLAUSIBLE,
  SCORE_WEIGHTS,
  TREND_SERIES,
  TRIAL_SUMMARY_MIN_RUNS,
  VERDICT_BANDS,
  ZONE_DRIFT_ABOVE_CEILING_PCT,
  ZONE_HELD_MAX_ABOVE_CEILING_PCT,
} from '@/lib/coaching/constants'
export { computeSessionDiff, labelChange, summariseDiff } from '@/lib/coaching/diff/sessionDiff'
export { acuteChronicRatioOrNull, shadowLoadPct, zoneDisciplineScore } from '@/lib/coaching/loadCalc'
export { checkAdjustmentTriggers, zoneDriftNoteOf } from '@/lib/coaching/planAdjustment'
export type { AdjustmentCheckInput, ProposedAdjustment } from '@/lib/coaching/planAdjustment'
export type { DistanceBucket } from '@/lib/coaching/postRaceReshape'
export { isUnclaimedOffPlanLog, offPlanLogBase, withSameRunAnswer } from '@/lib/coaching/offPlanLog'
export type { SameRunAnswer } from '@/lib/coaching/offPlanLog'
export { activityKey, bucketLoadByPlanWeek, EMPTY_LOAD, priorWeeks, dedupeRuns, isRun, copyKeys } from '@/lib/coaching/weeklyActualLoad'
export type { ActivityLogRow, WeeklyLoad } from '@/lib/coaching/weeklyActualLoad'
export { prescribedHrBand, zoneForSessionType } from '@/lib/coaching/zoneRules'
export type { Tier } from './planner/tier'
export { runnerAge } from './profile/age'
export { localDateOf, resolveAsOf } from './profile/asOf'
export { restDayGone } from '@/lib/coaching/restDayGone'
export { aggregateObserved, OBSERVED_WINDOW_DAYS } from './profile/observed'
export type { ObservedRows } from './profile/observed'
export { estimateBenchmarkFromRuns, vdotFromAerobicSpeedMs } from '@/lib/plan/aerobicEstimate'
export type { AerobicRun } from '@/lib/plan/aerobicEstimate'
export { catalogueRowFor } from '@/lib/plan/catalogueLink'
export { DAY_ORDER } from '@/lib/plan/days'
export { doubleAdvice } from '@/lib/plan/doubles'
export { easyPaceAsCeiling } from '@/lib/plan/easyPaceCeiling'
export {
  DAY_KEYS,
  resolveEffectiveDay,
  SESSION_OVERRIDE_COLUMNS,
  slotForOriginalDay,
} from '@/lib/plan/effectiveSessions'
export type { SessionOverride } from '@/lib/plan/effectiveSessions'
export { errorBaseline, statusForReason } from '@/lib/plan/enrichAttribution'
export { ENRICHED_STATES, hasAiCopy, neverEnrichedByDesign } from '@/lib/plan/enrichmentState'
export { repairEnrichedCopy } from '@/lib/plan/enrichRepair'
export { shouldServerPersist } from '@/lib/plan/enrichServerSave'
export { estimateVdotRange } from '@/lib/plan/estimateVdot'
export { resizeForDeferredFoundationAdd } from '@/lib/plan/foundationResize'
export { FUELLING_PRACTICE_NOTE, ULTRA_FUELLING_PREFIX } from '@/lib/plan/fuellingNotes'
export { isZ2CeilingCue } from '@/lib/plan/coachCues'
export { RACE_TOO_CLOSE_NOTE } from '@/lib/engine/planner/raceEveProtection'
export { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
export { quotesGoalPace, RACE_OPENING_PREFIX } from '@/lib/plan/goalPaceReach'
export { hrBandFor } from '@/lib/plan/hrBand'
export { hasInjuryKeyword } from '@/lib/plan/injuryScope'
export { assertPlausibleBenchmark, InputFieldError, volumeOffRuler } from '@/lib/plan/inputs'
// RECAL-TRIAL-UNDATED-01 — the clock `benchmarkProblem` refuses a future date on, so a date the route derives agrees with it.
export { localIsoDate } from '@/lib/plan/benchmarkCheck'
export {
  enforceViolations,
  labelImplications,
} from '@/lib/plan/invariants'
export type { Violation } from '@/lib/plan/invariants'
export { addDays, formatDate, parseDateLocal } from '@/lib/plan/length'
export { loadResidualWeekScope } from '@/lib/plan/loadResidualNote'
export { velocityAtFraction } from '@/lib/plan/paceBands'
export { isPaidDistance } from '@/lib/plan/paidDistance'
export { planRationaleNotes } from '@/lib/plan/planRationale'
export { REPAIRABLE_CODES } from '@/lib/plan/planRepairs'
export { isRunningSession } from '@/lib/plan/qualityCounts'
export { firstPlaceholder } from '@/lib/plan/renderGuidance'
export { stepParts } from '@/lib/plan/resolveMainSet'
export { generateRulePlan } from '@/lib/plan/ruleGeneration'
export { applyVdotDiscount } from '@/lib/plan/runnerPace'
export { displayDerivedSet } from '@/lib/plan/runWalkPlan'
export { EnrichedPlanSchema, PlanSchema } from '@/lib/plan/schema'
export { composeSession } from '@/lib/plan/sessionComposer'
export { sessionKmSelfPaced, weeksWithoutStatedDistance } from '@/lib/plan/sessionDistance'
export { planScale } from '@/lib/plan/planScale'
export { stagedRaceOf, stagedDisplay } from '@/lib/plan/stagedRacePlan'
export {
  coachingSessionType,
  isHardEffort,
  isHardEffortType,
  isLongRun,
  isQualityType,
  isTimeTrial,
} from '@/lib/plan/sessionRole'
export {
  validateSavedPlan,
  validateStoredPlan,
} from '@/lib/plan/validateStoredPlan'
export { calcVDOT, parseBenchmarkTime } from '@/lib/plan/vdot'
export { weekIntensityFlags } from '@/lib/plan/weekIntensityFlags'
export { isDateBeforePlan, isDateWithinWeek, isPlanComplete } from '@/lib/plan/weekResolution'
export { orderedWeekSessions } from '@/lib/plan/weekSessions'
export {
  planArcSeries,
  plannedCoveredKm,
  plannedCoveredKmOnDays,
  raceKm,
  weekVolumeLabel,
} from '@/lib/plan/weekVolume'
export { computeZones } from '@/lib/plan/zones'
export { RUN_UNMATCHED_REASONS } from './contracts/runOutcome'
export { storedPlanHadZones, stripZonesWithoutAMax } from './planner/zoneLabels'
