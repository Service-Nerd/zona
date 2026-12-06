/**
 * ADR-027 B4b (ARCH-ENG-012) — the MAINTENANCE HANDOFF, a `create` entry. ARCH-ENG-012 lists "maintenance handoff"
 * among the ways a plan is BORN: the finished race plan ends and a standalone maintenance plan replaces it (§75,
 * MAINT-06, ADR-013). Until this brick `app/api/maintenance-block/route.ts` read the race plan's weeks, derived §75's
 * five layers from them and assembled the new plan's meta itself: a caller editing plan JSON.
 *
 * ⚠️ BEHAVIOUR UNCHANGED, BY CONSTRUCTION. The derivation moved here line for line from the route. The route keeps
 * what is I/O (the plan, completion and health reads, the save) and the AI layer (`enrichMaintenanceBlock`, ADR-006),
 * which re-voices the weeks this returns.
 *
 * No I/O, no tier, no clock read: the route hands in `now`, completions and the recovery verdict.
 */
import type { Plan, RaceResult, Week } from '@/types/plan'
import { storedPlanHadZones, stripZonesWithoutAMax } from '@/lib/engine/planner/zoneLabels'
import { dropUnplacedTrialPromise } from '@/lib/engine/explain/planNoteTruth'
import { NOTE_SOURCES } from '@/lib/engine/explain/noteSources'
import {
  generateMaintenanceBlock, aggregatePlanResponse, inferRunDaysPerWeek, inferActualRunCadence, type MaintenanceIntent,
} from '@/lib/plan/maintenance'
import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'

export interface MaintenanceHandoffInput {
  /** The stored race plan. Never mutated. */
  plan: Plan
  /** Live `session_completions` rows (superseded rows already excluded by the caller). */
  completions: Array<{ rpe: number | null; fatigue_tag: string | null; week_n: number; session_day: string; status: string | null }>
  /** §75 Layer 4: RHR/HRV still off baseline today. */
  recoverySuppressed: boolean
  /** The POST body's `intent`, used only when the race result carries no `maintenance_intent`. */
  requestedIntent?: unknown
  now: Date
}

export type MaintenanceHandoff =
  /** `raceResult` is the result the handoff was built from, for the AI layer's prompt. */
  | { ok: true; plan: Plan; weeksAdded: number; raceResult: RaceResult }
  /** `already_maintained`: the plan already carries maintenance weeks (the route answers idempotently).
   *  `no_race_week`: nothing to hand off from. `no_result`: the race week has no logged result yet. */
  | { ok: false; reason: 'already_maintained' | 'no_race_week' | 'no_result' }

/** The race plan's notes still true of its maintenance block: they describe the RUNNER, not the race plan. The zones
 *  are the same zones, and an off-road runner is still off-road. */
const MAINTENANCE_KEEPS_NOTES: readonly string[] = ['hr_assumption_note', 'terrain_effort_note']
/** Race-plan meta outside the note register that still reaches the runner, or states a fact about the race plan's
 *  weeks or goal: the intros (free and paid), the quality-onset rationale, and the stamps the dropped notes explained. */
const RACE_PLAN_ONLY_META: readonly string[] = [
  'plan_intro', 'coach_intro', 'early_quality_onset', 'onset_yield',
  'load_residual_week', 'short_opening_block_weeks', 'uncovered_runway_weeks',
  'difficulty_band', 'hm_goal_anchor_withheld', 'intensity_reentry_weeks',
  // The race goal's decision record, whole: dropping half a pair leaves a stamp with no record behind it.
  'goal_pace_reach', 'goal_pace_withheld', 'goal_below_easy_ceiling', 'goal_beyond_measured_fitness',
  'prep_time_alternatives',
  // The model's prose and confidence about the RACE plan (ADR-006 enrichment of that plan, not this block).
  'notes', 'confidence_score', 'confidence_risks',
]

const isMaintenanceWeek = (w: Week) => w.phase === 'maintenance_restoration' || w.phase === 'maintenance_base'

type Refusal = Extract<MaintenanceHandoff, { ok: false }>['reason']
const lastRaceWeekOf = (plan: Plan): Week | undefined => plan.weeks.findLast(w => w.type === 'race' || (w as any).badge === 'race')

/** The trigger checks alone, with no inputs beyond the plan, so the route can answer a refusal BEFORE it reads
 *  completions and health samples (the order the route always had; code review). `createMaintenancePlan` runs the
 *  same checks, so a caller that skips this still gets the refusal. */
export function maintenanceHandoffBlocked(plan: Plan): Refusal | null {
  if (plan.weeks.some(isMaintenanceWeek)) return 'already_maintained'
  const lastRaceWeek = lastRaceWeekOf(plan)
  if (!lastRaceWeek) return 'no_race_week'
  if (!(lastRaceWeek as any).result_embedded) return 'no_result'
  return null
}

export function createMaintenancePlan(input: MaintenanceHandoffInput): MaintenanceHandoff {
  const { plan } = input
  const blocked = maintenanceHandoffBlocked(plan)
  if (blocked) return { ok: false, reason: blocked }
  const lastRaceWeek = lastRaceWeekOf(plan)!
  const raceResult = (lastRaceWeek as any).result_embedded as RaceResult

  const mCfg = GENERATION_CONFIG.POST_RACE_MAINTENANCE_BLOCK
  const nonMaint = plan.weeks.filter(w => !isMaintenanceWeek(w))

  // Layer 1 — BASE volume (the sustainable level the athlete built from), not peak.
  // Prefer base-phase weeks; fall back to the plan's non-deload training weeks.
  const baseWeeks = nonMaint.filter(w => w.phase === 'base' && (w as any).type !== 'deload' && (w.weekly_km ?? 0) > 0)
  const baseSource = baseWeeks.length ? baseWeeks : nonMaint.filter(w => (w.weekly_km ?? 0) > 0)
  const baseVols = baseSource.map(w => w.weekly_km ?? 0).sort((a, b) => a - b)
  const medianBase = baseVols.length ? baseVols[Math.floor(baseVols.length / 2)] : 0
  const baseWeeklyKm = Math.max(medianBase, mCfg.MIN_BASE_KM_FLOOR)

  // Layer 3 + §75 actual cadence — what the runner COMPLETED (frequency AND which days), falling back to the
  // plan-prescribed cadence when logs are too sparse to trust, then to meta.days_available.
  const planResponse = aggregatePlanResponse(input.completions)
  const actualCadence = inferActualRunCadence(nonMaint, input.completions, mCfg.ACTUAL_CADENCE_MIN_COMPLETED_RUNS)
  const runDaysPerWeek = actualCadence?.daysPerWeek ?? inferRunDaysPerWeek(nonMaint) ?? plan.meta.days_available ?? 4

  // Layer 2 — injuries (persisted on plan.meta).
  const injuryHistory = (plan.meta as any).injury_history as string[] | undefined

  // Layer 5 — intent from the post-plan review: the value persisted on the race result, then the request's, then
  // the conservative 'tick_over' default.
  const rawIntent = (raceResult as any).maintenance_intent ?? input.requestedIntent
  const intent: MaintenanceIntent = (['rest', 'tick_over', 'stay_sharp'].includes(rawIntent as string) ? rawIntent : 'tick_over') as MaintenanceIntent

  const weeks = generateMaintenanceBlock({
    raceResult,
    lastRaceWeek,
    baseWeeklyKm,
    raceDistanceKm: plan.meta.race_distance_km,
    daysAvailable: runDaysPerWeek,
    trainingDays: actualCadence?.dayKeys,
    injuryHistory,
    planResponse,
    recoverySuppressed: input.recoverySuppressed,
    intent,
  })

  // §75 / MAINT-06 — maintenance is its OWN plan object. The race plan ENDS: `savePlanForUser`'s race-change guard
  // (different race_name) archives it. week_n stays CONTINUOUS (the weeks carry n = lastRaceWeek.n + 1 …), so
  // maintenance completions never collide with the archived race plan's.
  const maintenancePlan: Plan = {
    meta: {
      ...plan.meta,
      plan_kind:               'maintenance',
      race_name:               plan.meta.race_name ? `After ${plan.meta.race_name}` : 'Post-race maintenance',
      race_date:               '',   // no upcoming race → countdown / projections no-op
      source_race_name:        plan.meta.race_name,
      // AUDIT-MAINTENANCE-KIND-01 — the three arguments `validateMaintenanceBlock` takes, captured HERE because this
      // is the only place they all exist; a stored row cannot recover `baseWeeklyKm`.
      source_base_weekly_km:   baseWeeklyKm,
      source_run_days_per_week: runDaysPerWeek,
      source_injured:          (injuryHistory?.length ?? 0) > 0,
      source_race_distance_km: plan.meta.race_distance_km,
      // The race date, captured BEFORE race_date is wiped, so post-race coaching knows when it was (ADR-013).
      source_race_date:        plan.meta.race_date || undefined,
      source_race_outcome:     (raceResult as any).outcome ?? undefined,
      source_finish_time:      (raceResult as any).finish_time ?? undefined,
      // ⚠️ The handoff's instant, before any AI enrichment, where the route used to stamp after it. Nothing reads
      // `meta.last_updated` (grep, 2026-12-05), so the gap of an enrichment's duration has no consumer.
      last_updated:            input.now.toISOString(),
    },
    weeks,
  }
  // ZONE-TEXT-NO-ZONES-01: no derivable max on the race plan, no "Zone 2" in its maintenance block either.
  // ⚠️ Only where the race plan had no zones (`storedPlanHadZones`: a derived or stored max, or any HR target).
  // Maintenance sessions never carry `hr_target`, so the race plan is the evidence.
  if (!storedPlanHadZones(plan)) stripZonesWithoutAMax(maintenancePlan)
  // The race plan's meta is spread in, so its notes about ITS weeks and ITS race came too: a ramp in week 7, a long run
  // that fell short, a goal pace, the weeks before it started. The maintenance block has none of those (code review,
  // B5-NOTE-TRUTH-JUDGED-01). Every registered plan note goes except the two about the runner (zones, terrain), and so
  // does the race plan's other runner-facing meta. Dropping a true note costs a sentence; keeping a false one tells the runner
  // something untrue about a plan they are no longer on.
  const mm = maintenancePlan.meta as unknown as Record<string, unknown>
  for (const { note } of NOTE_SOURCES) if (!MAINTENANCE_KEEPS_NOTES.includes(note)) delete mm[note]
  for (const k of RACE_PLAN_ONLY_META) delete mm[k]
  dropUnplacedTrialPromise(maintenancePlan)
  return { ok: true, plan: maintenancePlan, weeksAdded: weeks.length, raceResult }
}
