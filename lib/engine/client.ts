// FREE: infrastructure. ADR-027 B7 step 4 (ADR027-B7-DOORS), 2026-12-05.
//
// THE ENGINE'S BROWSER DOOR. Every engine name a client-reachable file imports comes through here,
// re-exported by name from the module that DECLARES it. `lib/engine/index.ts` is the server door
// and stays banned from client bundles (`lib/marketing/clientBundleBoundary.test.ts`).
//
// Why two doors: a client bundle takes a module's whole graph unless webpack may prune unused
// re-exports, and it may only because `next.config.js` marks both door files `sideEffects: false`.
// With that rule a page carries the declaring modules of the names it imports, which is what the
// bundle-boundary walker models for this file. Without it, one name from here would ship every
// module below to the browser.
//
// The list is DERIVED from what the app imports, never hand-grown: `lib/engine/doors.test.ts` fails
// if a name here has no importer (any app file, not only a client-reachable one), or if a product file deep-imports the engine.
// Grouped by declaring module, sorted. No `export *`.

export { FATIGUE_TAGS, isFatigueTag, SKIP_REASONS } from '@/lib/coaching/completionVocab'
export type { FatigueTag, SkipReason } from '@/lib/coaching/completionVocab'
export {
  ADJUST_ON_RPE_AT_LEAST,
  DUPLICATE_ACTIVITY,
  BEHIND_VERDICT_MIN_SESSIONS,
  COACH_EASY_SHARE_MIN_RUNS,
  COACH_EFFORT_MIN_RUNS,
  COACH_EFFORT_SPLIT_MIN_PCT,
  COACH_MOMENT_EASIEST_MARGIN_PTS,
  COACH_MOMENT_MIN_PRIOR_WEEKS,
  COACH_RECEIPT_EASY_MIN_PCT,
  COACH_RECEIPT_MAX,
  COACH_RECEIPT_NAME_Z45_MIN_PCT,
  COACH_RECEIPT_WINDOW_DAYS,
  EF_BASELINE_WINDOW,
  EF_DECLINE_THRESHOLD_PCT,
  FATIGUE_ACCUMULATION_THRESHOLD,
  FITNESS_SIGNAL_SESSION_THRESHOLD,
  LOAD_PICTURE_LOW_WEEKS_TO_NAME,
  LOAD_PICTURE_MIN_PRIOR_WEEKS,
  LOAD_RATIO,
  LONG_RUN_SHORTFALL_COMPLETION_PCT,
  READINESS,
  REFRAME_RISK,
  REFRAME_TIER,
  SHADOW_LOAD_THRESHOLD_PCT,
  TRACE_LATE_ONSET_FRACTION,
  TRACE_SMOOTHING_S,
  TRACE_SUSTAINED_ABOVE_S,
  TREND_PACE_CONFOUND_SEC_PER_KM,
  TREND_SERIES,
  ZONE_BLOCK_VERDICT_MIN_RUNS,
  ZONE_DRIFT_ABOVE_CEILING_PCT,
  ZONE_DRIFT_ELIGIBLE_SESSION_TYPES,
  ZONE_DRIFT_MIN_ROWS,
  ZONE_DRIFT_WINDOW,
  ZONE_HELD_MAX_ABOVE_CEILING_PCT,
} from '@/lib/coaching/constants'
export { computeSessionDiff, DIFF_DAY_ORDER, labelChange, labelSession } from '@/lib/coaching/diff/sessionDiff'
export type { SessionLike } from '@/lib/coaching/diff/sessionDiff'
export { laterLongRunsOf } from '@/lib/coaching/laterLongRuns'
export type { LaterLongRun } from '@/lib/coaching/laterLongRuns'
export { acuteChronicRatioOrNull, driftContextFor } from '@/lib/coaching/loadCalc'
export { isOffPlanLog, isUnclaimedOffPlanLog, sameRunAnswers, withSameRunAnswer } from '@/lib/coaching/offPlanLog'
export { dedupeRuns, isInsidePlanWeek, isLinked, isRun, copyKeys } from '@/lib/coaching/weeklyActualLoad'
export type { ActivityLogRow } from '@/lib/coaching/weeklyActualLoad'
export {
  hrBandForZoneString,
  prescribedHrBand,
  sessionHRBand,
  zoneForSessionType,
  zoneKeyForZoneString,
  zonesFromZoneString,
} from '@/lib/coaching/zoneRules'
export type { ZoneCopyKey, ZoneKey } from '@/lib/coaching/zoneRules'
export { DETECTED_TRIGGER_TYPES } from './contracts/triggers'
export type { TriggerType } from './contracts/triggers'
export type { BenchmarkEstimate } from '@/lib/plan/aerobicEstimate'
export { handoverInput, handoverSeenPatch, handoverState } from '@/lib/plan/baseBuildHandover'
export {
  BENCHMARK_DATE_UNKNOWN,
  BENCHMARK_DATE_UNKNOWN_COPY,
  BENCHMARK_DISTANCES,
  BENCHMARK_PROBLEM_COPY,
  benchmarkFromFields,
  benchmarkProblem,
} from '@/lib/plan/benchmarkCheck'
export type { BenchmarkFieldValues } from '@/lib/plan/benchmarkCheck'
export { catalogueRowFor, sessionDisplayLabel } from '@/lib/plan/catalogueLink'
export {
  BASE_BUILDING_TITLE,
  basePhaseLine,
  CHECKPOINT_THIS_WEEK_LINE,
  checkpointConsent,
  checkpointPassedLine,
  raceBlockLineFor,
  raceBlockTitle,
  STAGED_HERO_CHECKPOINT_LABEL,
  STAGED_HERO_TARGET_LABEL,
  WALK_RUN_START_LINE,
  WALK_RUN_START_TITLE,
} from '@/lib/plan/checkpointCopy'
export type { CheckpointConsent } from '@/lib/plan/checkpointCopy'
export { DAY_FULL_NAME, DAY_ORDER } from '@/lib/plan/days'
export type { Day } from '@/lib/plan/days'
export { isDeloadWeekObject } from '@/lib/plan/deloadCadence'
export { isDesignedRefusal } from '@/lib/plan/designedRefusal'
export { doubleAdvice, moveChoices, SLOT_LABEL } from '@/lib/plan/doubles'
export { easyPaceAsCeiling, splitPaceQualifier } from '@/lib/plan/easyPaceCeiling'
export { resolveEffectiveDay, SESSION_OVERRIDE_COLUMNS, soleSession } from '@/lib/plan/effectiveSessions'
export type { SessionOverride } from '@/lib/plan/effectiveSessions'
export { evaluateCheckpoint } from '@/lib/plan/engine'
export { firstRunOfPlan } from '@/lib/plan/firstRun'
export type { FirstRun } from '@/lib/plan/firstRun'
export { FITNESS_RANK, recommendFitnessLevel } from '@/lib/plan/fitnessAssessment'
export type { FitnessLevel } from '@/lib/plan/fitnessAssessment'
export { GENERATION_CONFIG, raceDistanceKey } from '@/lib/plan/generationConfig'
export { hrGuardableAge, resolveHrSave, BIRTH_YEAR_DECLINE } from '@/lib/plan/hrSaveResolution'
export { loadResidualWeekScope } from '@/lib/plan/loadResidualNote'
export { tuneUpOfferedOn } from '@/lib/plan/tuneUpPlacement'
export { isReengagementWeek } from '@/lib/plan/maintenance'
export { resolveMaxHr } from '@/lib/plan/maxHrGuard'
export { flareUpKeyFor, keptRecency } from '@/lib/plan/longRunTimeCap'
export type { InjuryRecency, InjuryRecencyAnswer } from '@/lib/plan/longRunTimeCap'
export {
  applyEdits,
  canModifyPlan,
  consequenceFor,
  editsResetLoggedWeeks,
  longRunDayEdits,
  MODIFIABLE_ROWS,
  modifiableRowsFor,
  MODIFY_GROUP_LABELS,
  pendingRows,
  rebuildsBaseBuild,
  RUN_DAYS_REFUSAL,
  runDaysEdits,
  runDaysOf,
} from '@/lib/plan/modifyPlan'
export type { ModifiableKey, ModifyGroup, PlanEdits, RunDaysRefusal } from '@/lib/plan/modifyPlan'
export { sessionNotesAreAiAuthored } from '@/lib/plan/notesProvenance'
export { planMove } from '@/lib/plan/overrideMoves'
export type { OverrideRow } from '@/lib/plan/overrideMoves'
export { bandCeiling, buildPaceFromVDOT } from '@/lib/plan/paceBands'
export type { PaceGuide } from '@/lib/plan/paceBands'
export { adjustmentLines, adjustmentLinesByStep, adjustmentSummaryClause } from '@/lib/plan/planAdjustments'
export { explainPlanDelta } from '@/lib/plan/planDeltaExplain'
export { planRationaleNotes, citedShortfallNotes } from '@/lib/plan/planRationale'
export { DIFFICULTY_SHORTFALL_LEAD, DIFFICULTY_SHORTFALL_NOTE } from '@/lib/plan/difficultyNotes'
export { planScale } from '@/lib/plan/planScale'
export type { PlanScale } from '@/lib/plan/planScale'
export { PLAN_SIGNATURES } from '@/lib/plan/planSignatures'
export { raceDateRefused, raceDateRunway, foundationChoiceNeeded, FOUNDATION_DECISIONS, type FoundationDecision } from '@/lib/plan/raceDateRunway'
export { raceLabelFor } from '@/lib/plan/raceLabel'
export { withProfileHr } from '@/lib/plan/rebuildInput'
export {
  guidanceContextFromSession,
  planProseContext,
  renderGuidance,
  renderPlanProse,
} from '@/lib/plan/renderGuidance'
export { missingRpeNudges } from '@/lib/plan/rpeNudges'
export { generateRulePlan } from '@/lib/plan/ruleGeneration'
export { displayDerivedSet } from '@/lib/plan/runWalkPlan'
export { PlanSchema } from '@/lib/plan/schema'
export { composeSession } from '@/lib/plan/sessionComposer'
export type { SessionStructure } from '@/lib/plan/sessionComposer'
export { sessionKmSelfPaced, weekEasyMinPerKm, weeksWithoutStatedDistance } from '@/lib/plan/sessionDistance'
export {
  coachingSessionType,
  isHardDay,
  isHardEffort,
  isHardEffortType,
  isTimeTrial,
  isLongRun,
  isQualitySession,
  isRunSessionType,
} from '@/lib/plan/sessionRole'
export {
  buildSessionRows,
  buildStepGroups,
  paceMeanSecPerKm,
  parseLength,
  resolveDisplayFigures,
} from '@/lib/plan/sessionSteps'
export type { SessionRow, StepRow } from '@/lib/plan/sessionSteps'
export {
  checkpointPassed,
  declaredVolumeEdit,
  generateStagedRacePlan,
  isCheckpointWeek,
  stagedDisplay,
  stagedRaceOf,
  stagingDoorKm,
} from '@/lib/plan/stagedRacePlan'
export type { CheckpointChoice, StagedDisplay, StagedRace } from '@/lib/plan/stagedRacePlan'
export { calendarChangedWeeks, isRaceIdentityChange } from '@/lib/plan/supersede'
export { validateSavedPlan } from '@/lib/plan/validateStoredPlan'
export { VO2_CATALOGUE_IDS } from '@/lib/plan/vo2CatalogueIds'
export { volumePairMessage, volumePairProblem } from '@/lib/plan/volumeConsistency'
export { ACK_FIELD, ACK_LABEL, warnKindOf, withAcknowledgement } from '@/lib/plan/warnAcknowledgement'
export type { WarnKind } from '@/lib/plan/warnAcknowledgement'
export { HEAVIER_SUFFIX, HEAVIER_WEEK_COACH_LINE, HEAVIER_WEEK_LABEL, HEAVIER_WEEK_LINE, TUNE_UP_LINE } from '@/lib/engine/explain/weekLines'
export { overrunNoteApplies, reconcileWeekdayOverrunNotes } from '@/lib/plan/weekdayOverrunNote'
export {
  getCurrentWeek,
  getCurrentWeekIndex,
  getCurrentWeekN,
  getCurrentWeekOrdinal,
  getSessionsForDate,
  getWeekIndexForDate,
  isDatePastWeek,
  parseLocalDate,
  weekNAt,
} from '@/lib/plan/weekResolution'
export { planArcSeries, weekVolumeLabel } from '@/lib/plan/weekVolume'
export {
  MAX_WEEKDAY_CHIPS,
  WIZARD_BIRTH_YEAR_AGE_MAX, wizardBirthYearOrNull,
  WIZARD_BIRTH_YEAR_AGE_MIN,
  WIZARD_DAY_BUDGET_MINS,
  WIZARD_DISTANCES,
  WIZARD_HARD_SESSIONS,
  WIZARD_INJURIES,
  WIZARD_LEVELS,
  WIZARD_RECENT_QUALITY,
  WIZARD_TERRAINS,
  WIZARD_TRAINING_AGES,
} from '@/lib/plan/wizardOptions'
export type { HardSessionRelationship, RecentQuality, WizardTerrain } from '@/lib/plan/wizardOptions'
export { applyHrToPlan } from '@/lib/plan/zones'
export { runnerAge } from '@/lib/engine/profile/age'
