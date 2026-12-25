// AI-DEPTH-08 — post-race plan reshape rule engine
// FREE — infrastructure (deterministic structural changes only; no AI calls here)
//
// Consumes: Plan + RaceResult + raceWeekN
// Produces: structurally reshaped plan with recovery weeks applied
//
// Architecture: this is the deterministic step 1 of the hybrid pattern (ADR-006).
// The AI enricher (lib/ai/prompts/postRaceReshape.ts → Sonnet) adds
// per-session coach notes and the summary paragraph. Enricher failure is silent —
// the rule-engine shape is always the fallback.
//
// Volume reference: plan peak weekly_km (max across all weeks).
// Recovery config: keyed by race distance bucket (CoachingPrinciples §62).
// Taper protection: weeks within TAPER_PROTECTION_WEEKS of a future race are
// never touched — the runner may still have a Race B.

import { isHardDay } from '@/lib/plan/sessionRole'
import { scaleSessionAnchors, minPerKmOf } from '@/lib/plan/scaleSessionAnchors'
import { sessionFloorsFor, type SessionFloors } from '@/lib/plan/sessionFloors'
import { isLongRun, isHardEffort } from '@/lib/plan/sessionRole'
import type { Plan, Session, Week, RaceResult } from '@/types/plan'
import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import { TAPER_PROTECTION_WEEKS } from '@/lib/coaching/constants'

// ── Types ─────────────────────────────────────────────────────────────────────

export type DistanceBucket = keyof typeof GENERATION_CONFIG.POST_RACE_RECOVERY_BY_DISTANCE

export interface ReshapeOutput {
  /** Full reshaped plan — ready to present as preview or save directly. */
  reshapedPlan: Plan
  /** 1-indexed week numbers that were structurally modified. */
  weeksAffected: number[]
  /** Total sessions whose type/volume was changed. */
  sessionsModified: number
  /** Distance bucket used to select the recovery config. */
  distanceBucket: DistanceBucket
  /** Plan peak weekly_km used as volume reference. */
  peakWeeklyKm: number
  /** Number of recovery curve weeks (full window length). */
  recoveryWindowWeeks: number
}

// ── Distance bucketing ────────────────────────────────────────────────────────

export function getDistanceBucket(km: number): DistanceBucket {
  if (km <= 6)   return '5K'
  if (km <= 12)  return '10K'
  if (km <= 23)  return 'HM'
  if (km <= 45)  return 'MARATHON'
  if (km <= 75)  return '50K'
  return '100K'
}

// ── Session classification ────────────────────────────────────────────────────
// `isHardDay` (sessionRole.ts, QUALITY-TYPE-NO-OWNER-01): §62 converts quality AND the long run. The local set this
// replaced named `'long'`, which no session is ever typed, so long runs were never converted.


// ── Session transformers ──────────────────────────────────────────────────────

/** Convert a quality/long session to a passive recovery run for week+1/+2. */
function toRecoveryRun(session: Session, targetKm: number, floors: SessionFloors): Session {
  const km = Math.max(floors.easy, Math.round(targetKm * 2) / 2)
  // 🔴 THE DURATION WAS DIMENSIONALLY WRONG. It read
  // `km / (session.duration_mins / (session.distance_km ?? km))`, i.e. km ÷ (min/km), which is
  // **km² per minute**. A 20 km / 140 min long run converted to a 3 km recovery run came back
  // as **0.4 minutes** and the runner was shown "3 km · 0 min". The quantity wanted is
  // `km × minPerKm`, and `minPerKmOf` prices the ORIGINAL session through the owner so a
  // duration-anchored one (no `distance_km` to divide by) is priced too.
  const pace = minPerKmOf(session)
  // BUILT, NEVER SPREAD (RECOVERY-RUN-STALE-FINISH-01). `...session` cleared fields one at a time and missed six: a
  // converted long run kept its "Finish at" pace, and a converted hard session its interval steps. Only the slot's
  // identity and the unit it is measured in survive; a field added to `Session` later cannot leak in.
  return {
    ...(session.id != null && { id: session.id }),
    ...(session.primary_metric != null && { primary_metric: session.primary_metric }),
    ...(session.duration_anchored != null && { duration_anchored: session.duration_anchored }),
    type: 'recovery',
    label: 'Easy recovery',
    detail: null,
    distance_km:   km,
    duration_mins: pace != null ? Math.round(km * pace) : undefined,
    zone:          'Zone 1–2',
    rpe_target:    3,
    key_session:   false,
  }
}

/**
 * Scale a run session, preserving its type and character — and its ANCHOR.
 *
 * 🔴 This had three of the four defects in `SCALE-SESSION-OWNER-01`'s table: inert on a
 * duration-anchored session (`sessionsModified: 2` against 6 on a duration-anchored plan), the
 * duration left stale beside a cut distance (`dist=4 mins=140`), and a **hardcoded
 * `Math.max(3, …)`** where `TAPER-FLOOR-FLAT-01` moved the taper onto `sessionFloorsFor` on
 * 2026-09-19 and nobody carried it across. All three now come from the one owner.
 */
function scaleSession(session: Session, scaleFactor: number, floors: SessionFloors): Session {
  return scaleSessionAnchors(session, scaleFactor, {
    floorKm: isLongRun(session) ? floors.long : isHardEffort(session) ? floors.quality : floors.easy,
    kmPrecision: 0.5,
    clearCoachNotes: true,
  })
}

// ── Main reshape function ─────────────────────────────────────────────────────

/**
 * Compute a structurally reshaped plan after a race.
 *
 * Returns null if there are no weeks remaining after the race
 * (plan is complete — nothing to reshape).
 */
export function computePostRaceReshape(
  plan: Plan,
  result: RaceResult,
  raceWeekN: number,  // 1-indexed
): ReshapeOutput | null {

  // Must have weeks after the race
  if (raceWeekN >= plan.weeks.length) return null

  // §113 Am.1 / TAPER-FLOOR-FLAT-01 — the floors are resolved for the RUNNER, never read flat.
  // This path used a hardcoded `3` until 2026-11-10; a plan with no recorded `generator_input`
  // resolves to the configured floors unchanged, which is what "we do not know" must mean.
  const floors: SessionFloors = sessionFloorsFor(plan.meta.generator_input?.longest_recent_run_km)

  // Distance: prefer the logged actual distance, fall back to plan target
  const distKm = result.distance_km ?? plan.meta.race_distance_km
  const bucket = getDistanceBucket(distKm)
  const recoveryConfig = GENERATION_CONFIG.POST_RACE_RECOVERY_BY_DISTANCE[bucket]

  // Peak weekly_km — volume reference for recovery curve
  const peakWeeklyKm = Math.max(1, ...plan.weeks.map(w => w.weekly_km ?? 0))

  // Find next race after raceWeekN to protect its taper
  const nextRaceWeekN = (() => {
    const idx = plan.weeks.findIndex(
      (w, i) => i + 1 > raceWeekN && (w.type === 'race' || w.type === 'race_event' || w.badge === 'race')
    )
    return idx >= 0 ? idx + 1 : null
  })()

  // Reshape window: up to (but not including) any future race taper
  const windowEnd = nextRaceWeekN
    ? nextRaceWeekN - TAPER_PROTECTION_WEEKS - 1
    : plan.weeks.length

  if (windowEnd < raceWeekN + 1) return null  // taper gap eats all remaining weeks

  // Deep-clone only the weeks we might mutate
  const reshapedWeeks: Week[] = plan.weeks.map(w => ({
    ...w,
    sessions: { ...w.sessions },
  }))

  const weeksAffected: number[] = []
  let sessionsModified = 0

  // ADJUST-WEEK-COORD-01 — this path is in ORDINALS (1-based positions) end to end: the client
  // sends `raceWeekIdx + 1`, `embedRaceResult` and `injectAIEnrichment` compare `i + 1`, and
  // `weeks_affected` is stored and read back in the same coordinate. Consistent, so left; named
  // an ordinal here so it is not read as a `week.n` key. ADR-027 B4b moves it onto `week.n`.
  for (let weekOrdinal = raceWeekN + 1; weekOrdinal <= windowEnd; weekOrdinal++) {
    const weekN = weekOrdinal
    const weekIndex = weekOrdinal - 1
    const week = reshapedWeeks[weekIndex]
    if (!week) continue

    const curveIndex = weekN - raceWeekN - 1   // 0 = first week after race
    const curvePct  = recoveryConfig.volume_curve_pct[curveIndex] ?? null
    const isInRecoveryWindow = curvePct !== null
    const isQualityBlackout  = curveIndex < recoveryConfig.quality_blackout_weeks

    if (!isInRecoveryWindow) continue  // past recovery window — leave untouched

    const targetKm    = peakWeeklyKm * (curvePct / 100)
    const scaleFactor = curvePct / 100

    // Count active (non-rest) sessions for per-session km budget
    const activeDays = Object.values(week.sessions).filter(
      s => s && s.type !== 'rest'
    ).length
    const sessionBudgetKm = targetKm / Math.max(1, activeDays)

    const newSessions: Week['sessions'] = {}
    for (const [day, session] of Object.entries(week.sessions) as [string, Session | undefined][]) {
      const d = day as keyof Week['sessions']
      if (!session) { newSessions[d] = session; continue }
      if (session.type === 'rest') { newSessions[d] = session; continue }

      if (isQualityBlackout && isHardDay(session)) {
        newSessions[d] = toRecoveryRun(session, sessionBudgetKm, floors)
        sessionsModified++
      } else {
        const scaled = scaleSession(session, scaleFactor, floors)
        newSessions[d] = scaled
        if (scaled !== session) sessionsModified++
      }
    }

    reshapedWeeks[weekIndex] = {
      ...week,
      sessions:   newSessions,
      weekly_km:  Math.round(targetKm * 10) / 10,
      type:       curveIndex === 0 ? 'deload' : week.type,
      label:      isQualityBlackout
        ? (curveIndex === 0 ? 'Recovery week' : 'Return to running')
        : week.label,
      theme: isQualityBlackout
        ? (curveIndex === 0
            ? 'Rest. Absorb the race. Do nothing until it feels like too much nothing.'
            : 'Easy only. Quality sessions return next week.')
        : week.theme,
    }

    weeksAffected.push(weekN)
  }

  if (weeksAffected.length === 0) return null

  const reshapedPlan: Plan = { ...plan, weeks: reshapedWeeks }

  return {
    reshapedPlan,
    weeksAffected,
    sessionsModified,
    distanceBucket: bucket,
    peakWeeklyKm,
    recoveryWindowWeeks: recoveryConfig.volume_curve_pct.length,
  }
}
