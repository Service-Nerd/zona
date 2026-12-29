import { assessFatigueWindow, type FatigueSignalRow } from './fatigueAccumulation'
import {
  LOAD_RATIO,
  SHADOW_LOAD_THRESHOLD_PCT,
  EF_DECLINE_THRESHOLD_PCT,
  MAX_ADJUSTMENTS_PER_WEEK,
  MIN_QUALITY_GAP_HOURS,
  TAPER_PROTECTION_WEEKS,
  MAX_VOLUME_INCREASE_PCT,
  ZONE_DRIFT_ABOVE_CEILING_PCT,
  FATIGUE_HIGH_TAGS,
  FATIGUE_ACCUMULATION_THRESHOLD,
  FATIGUE_SOFTENING_LONG_RUN_PCT,
  FATIGUE_DAY_OFF_MIN_RUNS,
  READINESS,
  FITNESS_SIGNAL_PACE_SCORE_MAX,
  FITNESS_SIGNAL_HR_CEILING_MAX,
  FITNESS_SIGNAL_SESSION_THRESHOLD,
  FITNESS_SIGNAL_MIN_PLAN_WEEKS,
  LONG_RUN_SHORTFALL_COMPLETION_PCT,
  LONG_RUN_SHORTFALL_CONSECUTIVE,
  LONG_RUN_SHORTFALL_REDUCE_PCT,
} from './constants'
import { acuteChronicRatio, shadowLoadPct, zoneDisciplineScore, zoneDriftScore } from './loadCalc'
import { weekHasRestDay, findQualityLongSpacingViolations } from '@/lib/plan/invariants'
import { scaleSessionAnchors } from '@/lib/plan/scaleSessionAnchors'
import { isLongRun, isHardDay, isHardDayLabel, isQualitySession, isHardEffort, isRunSessionType } from '@/lib/plan/sessionRole'
import { restSession } from '@/lib/plan/weekSessions'
import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import { BRAND } from '@/lib/brand'
import { swapToEasy } from './easySwap'
import { easeRuns, isEasyRun } from './easeRuns'
import { withoutStrides } from '@/lib/plan/neuromuscular'
import { FUELLING_PRACTICE_NOTE, ULTRA_FUELLING_PREFIX } from '@/lib/plan/fuellingNotes'
import type { Plan, Session } from '@/types/plan'
import { formatDuration } from '@/lib/format'

export type AdjustmentType = 'reduce_volume' | 'swap_session' | 'extend_recovery' | 'reorder_sessions' | 'flag_for_review'

// ─── SYNC RULE ────────────────────────────────────────────────────────────────
// Whenever you add, remove, or materially change a TriggerType, you MUST update
// the "What we watch for" disclosure in DashboardClient.tsx → MeScreen (search
// "What we watch for"). That copy is the user-facing contract for what this
// engine does. It's on the same screen as the Auto-adjust toggle — the runner
// reads it to decide whether to trust the feature with their plan.
// ─────────────────────────────────────────────────────────────────────────────
// 🔴 ADJUST-TRIGGER-MANUAL-DEAD-01 (2026-10-08) — `'manual'` WAS REMOVED FROM THIS UNION.
// It had **zero producers**: nothing in the repo ever constructed `{ type: 'manual' }`, and
// no stored `plan_adjustments` row carries it. The "Check now" button does not emit a
// trigger — it sets `body.manual`, which `adjust-plan/route.ts` reads as `isManual` to gate
// throttling and confirmation, and whatever actually fires carries its OWN type.
//
// ⚠️ IT WAS NOT HARMLESS, AND THAT IS WHY IT WENT. The SLT's "eleven live triggers" is this
// union's LENGTH, and the founder asked for those eleven to be put on the website. One
// could never fire and two more (`skip_with_reason`, `session_reorder`) are the runner
// telling us rather than us noticing — so the honest number of things we WATCH FOR is
// **eight**. A dead union member became a marketing claim.
//
// `triggerProducers.test.ts` now fails the build if any member loses its producer.
//
// ⚠️ THE ARRAY IS THE SOURCE AND THE TYPE IS DERIVED FROM IT, not the other way round.
// `scripts/backtest-adjustment-triggers.ts` had hand-written its own copy of these ten, and
// the compiler caught it diverging the moment `'manual'` was removed. A vocabulary with two
// hand-maintained copies is this repo's most-recorded defect shape, so there is now one.
// MOVED to `@/lib/engine/contracts/triggers` (ADR-027 B3 step 4b): L2's trigger catalogue names
// these, and importing THIS module to get them would drag `invariants`, `scaleSessionAnchors` and
// the rest of the adjustment engine into a contract layer (ARCH-ENG-001). Re-exported here so every
// existing consumer is untouched and there is still exactly one definition.
export { TRIGGER_TYPES, DETECTED_TRIGGER_TYPES, type TriggerType } from '@/lib/engine/contracts/triggers'
import type { TriggerType } from '@/lib/engine/contracts/triggers'
import type { LaterLongRun } from './laterLongRuns'
import { dayIsItsOwn } from './restDayGone'

export interface AdjustmentTrigger {
  type:   TriggerType
  detail: Record<string, unknown>
}

export interface ProposedAdjustment {
  weekN:          number
  trigger:        AdjustmentTrigger
  adjustmentType: AdjustmentType
  summary:        string
  sessionsBefore: Session[]
  sessionsAfter:  Session[]
  /** §112 Am. 4: long runs in later weeks held back with this one. Absent on every other change. */
  laterLongRuns?: LaterLongRun[]
  /** Advice alone, no run changed: `summary` is shown as written, never reworded by the model (§112 Am. 6). */
  wordsOnly?: true
  requiresConfirmation: boolean
}

export interface AdjustmentCheckInput {
  /** The current week's KEY, `week.n` (ADJUST-WEEK-COORD-01). Negative in a foundation block. */
  currentWeekN:     number
  /** The final week's KEY, so `totalWeeks - currentWeekN` is weeks remaining in ONE coordinate. */
  totalWeeks:       number
  /** How many weeks the runner is into the plan, counting from 1 (the 1-based POSITION). Read
   *  only by the fitness-signal "plan is established" gate, which counts weeks trained, not a
   *  key. Absent → `currentWeekN`, which equals it on every plan without foundation weeks. */
  weeksIntoPlan?:   number
  currentWeekSessions: Session[]
  /** The whole plan. Read only by a swap to easy, for the runner's own easy targets and weekday limits (`easySwap.ts`).
   *  Required, so a caller that has no plan to give says so with `null`. */
  plan: Pick<Plan, 'weeks' | 'meta'> | null
  /** This week's days (0 = Monday) the runner has already answered. The fatigue and efficiency swaps never
   *  rewrite one: the runner has run it. */
  settledDays?: readonly number[]
  /** This week's days (0 = Monday) skipped, a subset of `settledDays`: a skipped run no longer counts as one the week holds. */
  skippedDays?: readonly number[]
  /** The first day of this week that has not passed (0 = Monday … 7 = the week is over). */
  todayIdx?: number
  /** The first day a run may still be to do. Earlier than `todayIdx` when the runner's own date is not certain. Absent: `todayIdx`. */
  openFromIdx?: number
  /** The day each planned day's session is on after the runner's moves (`effectiveDayIndexes`). Absent: nothing moved. */
  dayOf?: readonly number[]
  /** §112 Am. 6: which run becomes the rest day, asked for when the next one is refused. Default the next one still to do. */
  restDay?: number
  /** A session this week was skipped for injury or illness: a load cut may not then claim the resume (§112 Am. 3). */
  injurySkipThisWeek?: boolean
  /** §112 Am. 2: which part of an easing to build, asked for when the whole breaks a rule. `swap` and `trim` are the
   *  worn-out runner's, `smaller` theirs in a build-up block; `without_long` leaves the long run alone (load and injury). `resumes` is the whole
   *  load cut with the long run marked, so next week steps from its planned size (§112 Am. 3); `as_set` is the
   *  whole worn-out easing without that mark; `words` is advice with no run shortened: an injury skip's (§112 Am. 5) or a worn-out runner's (Am. 6). Default the whole. */
  offerPart?: 'whole' | 'resumes' | 'as_set' | 'swap' | 'trim' | 'without_long' | 'smaller' | 'words'
  /** Runs matched to a prescribed session (LOG-OFFPLAN-01). Drives the ratio. */
  linkedKm:         number
  /** Runs the plan did not prescribe. Drives shadow load ONLY — never the ratio. */
  offPlanKm:        number
  plannedKm:        number
  priorWeeksKm:     number[]
  // TRIGGER-AUDIT-01 — `aboveCeilingPct` added so the drift trigger can key on the
  // DIRECTION of the miss. `hrInZonePct` stays for the descriptive ledger figure.
  hrInZoneData:     { hrInZonePct: number | null; aboveCeilingPct: number | null; actualLoadKm: number | null }[]
  efTrendPct:       number | null
  adjustmentsThisWeek: number
  currentPhase?:    'base' | 'build' | 'peak' | 'taper'
  /** Fatigue tags from session_completions, ordered chronologically (oldest first). */
  /** @deprecated §112 — superseded by `recentFatigueRows`, which can see a
   *  skip. Retained so existing callers keep compiling; it is no longer read. */
  recentFatigueTags?: string[]
  /**
   * §112 — the completions window, CHRONOLOGICAL, oldest first. Carries both
   * columns because a skip reports cost through `skip_reason` while a completed
   * session reports it through `fatigue_tag`.
   */
  recentFatigueRows?: FatigueSignalRow[]
  /**
   * RPE signal from most-recently logged session.
   * Triggers RPE-disconnect coach note when rpe >= 8 on easy/long.
   */
  rpeSignal?: { rpe: number; sessionType: string }
  /**
   * Skip signal from a user-initiated skip.
   * reason maps to: 'Life got busy' | 'Bad weather' | 'Too tired' | 'Injury / illness'
   * weekSessionsByDay: current week's sessions keyed by day ('mon'…'sun'), used to find free slots.
   */
  skipSignal?: {
    reason: string
    sessionType: string
    sessionDay: string
    weekSessionsByDay: Record<string, Session | undefined | null>
    /** SKIP-MAKEUP-DAY-01 — the days the runner cannot train (`days_cannot_train`, short form). A make-up never lands
     *  on one. */
    blockedDays?: string[]
    /** SKIP-MAKEUP-DAY-01 — the first day of this week that has not passed (0 = Monday … 7 = the week is over). A
     *  make-up is never proposed into the past. */
    earliestDayIdx?: number
  }
  /**
   * Reorder signal: user wants to move a session from one day to another.
   * The reorder check bypasses taper protection — it's always user-initiated.
   */
  reorderSignal?: { fromDay: string; toDay: string }
  /**
   * ENGINE-01 — Recent quality session analyses for the fitness-signal trigger.
   * Each entry is one analysed quality/interval/tempo session.
   * paceScore ≤ FITNESS_SIGNAL_PACE_SCORE_MAX = ran faster than target band.
   * hrAboveCeilingPct ≤ FITNESS_SIGNAL_HR_CEILING_MAX = HR stayed controlled.
   */
  recentQualityAnalyses?: Array<{
    paceScore:          number | null
    hrAboveCeilingPct:  number | null
    weekN:              number
  }>
  /**
   * ENGINE-02 — Recent long run analyses for the distance-shortfall trigger.
   * plannedKm is the plan's prescribed distance for that session.
   * actualKm is what was logged.
   * weekN is used to detect consecutive-week shortfall.
   */
  recentLongRunAnalyses?: Array<{
    actualKm:   number | null
    plannedKm:  number | null
    // §66 Amendment 1 — the TIME axis. A Zonna session is anchored EITHER by
    // distance OR by duration (SESSION-KM-01), and §80 holds that a
    // duration-anchored session's prescription IS its time on feet. Both pairs
    // are supplied; `shortfallAxis` below picks the one that is real.
    actualMins?:  number | null
    plannedMins?: number | null
    weekN:      number
  }>
  /**
   * Pre-session readiness signal — composite of RHR / HRV / sleep deviations
   * from the user's 14-day baseline. Fires only on quality/long days, only
   * when `hasBaseline` is true. The only signal that fires *before* the run.
   * See CoachingPrinciples §59.
   */
  readinessSignal?: {
    sessionType:    string
    sessionDay:     string
    isElevatedRHR:  boolean
    isLowHRV:       boolean
    isShortSleep:   boolean
    /** DS-05 — adequate total sleep but low deep-sleep share. */
    isPoorSleepQuality: boolean
    /** ENGINE-03-pre — the firing decision (RHR-alone noise-hardened). */
    softeningWarranted: boolean
    hasBaseline:    boolean
  }
}

const DAY_ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
// MOVED to `./constants` with its siblings (ADR-027 B3 step 4b), value unchanged. Re-exported
// because `triggerInputs.ts` imports it FROM THIS MODULE on purpose, to avoid a second copy.
export { RPE_DISCONNECT_THRESHOLD } from './constants'
import { RPE_DISCONNECT_THRESHOLD } from './constants'
const SKIP_INJURY_VOLUME_REDUCTION = 0.85  // 15% cut per session
const LOAD_TRIM_FACTOR = 0.85              // the same 15%, for a high load ratio
const HILL_TYPES = new Set(['hills', 'hill_repeats'])

/**
 * Checks automatic triggers and returns at most one proposed adjustment.
 * Priority: skip > reorder > fatigue > load ratio > readiness > zone_drift >
 * shadow_load > ef_decline > RPE disconnect.
 * Readiness sits above zone_drift because it fires pre-session — earliest in
 * the user's day (CoachingPrinciples §59).
 * Returns null if no adjustment warranted or guards prevent it.
 */
/** The race-pace lines: §25's "Final 40% at MP: 5:41 /km." and §24b's "Middle 20% (≈3 km) at …" / "Final 30% (≈4.5 km) at …". */
const RACE_SEGMENT_LINE = /^(Middle|Final) \d+% (?:\(≈[^)]*\) )?at /
const segmentPart = (line: string) => line.match(RACE_SEGMENT_LINE)?.[1]
const noteLines = (s: Session | null | undefined): string[] => ((s?.coach_notes ?? []) as (string | undefined)[]).filter((n): n is string => !!n)
const isFuellingLine = (n: string) => n === FUELLING_PRACTICE_NOTE || n.startsWith(ULTRA_FUELLING_PREFIX)
/** A share stays true on a trimmed run; its kilometres do not. */
const withoutKm = (line: string) => line.replace(/^((?:Middle|Final) \d+% )\(≈[^)]*\) /, '$1')

/**
 * ENRICH-LR-SEGMENT-NOTE-01 (code review, fix round) — a reshape that KEEPS a long run's race-pace finish stamped
 * (`lr_segment_pace` survives `...s`, so the card's header still says "Finish at 5:41 /km") keeps the note that says how
 * much of the run that is. Four builders replace the notes with one line of their own and dropped it, so the runner was
 * told to finish at race pace by the header and given no share by the note.
 *
 * ⚠️ IT RESTORES CONSISTENCY, IT DECIDES NOTHING. Whether a trim, fatigue, readiness or injury reshape SHOULD keep the
 * finish is a coaching question, filed as RESHAPE-LR-SEGMENT-NOTE-01. Until it is ruled the stamp stays (as before) and
 * the note now agrees with it. Matched by session `id`, never by day: a reorder moves sessions between days.
 */
export const isInjurySkip = (p: Pick<ProposedAdjustment, 'trigger'>) => p.trigger.type === 'skip_with_reason' && p.trigger.detail.reason === 'Injury / illness'

function keepPrescribedLines(p: ProposedAdjustment | null): ProposedAdjustment | null {
  if (!p) return p
  const before = new Map(p.sessionsBefore.filter(Boolean).map(s => [s.id, s]))
  let changed = false
  const sessionsAfter = p.sessionsAfter.map((s, i) => {
    const isRun = (x: Session | null | undefined) => !!x && (x.type === 'easy' || isLongRun(x))
    if (!s || !isRun(s)) return s
    const own = noteLines(s)
    // A make-up session has no id. It stays in its slot, so it is compared with that slot, never with the run it copied.
    const was = s.id ? before.get(s.id) : p.sessionsBefore[i]
    const sameLength = was?.distance_km === s.distance_km && was?.duration_mins === s.duration_mins
    const segments = !s.lr_segment_pace ? [] : noteLines(was).filter(segmentPart)
      .map(n => { const line = own.find(o => segmentPart(o) === segmentPart(n)) ?? n; return sameLength ? line : withoutKm(line) })
    // §24e's fuelling and §28's strides are prescription too, and every builder that writes its own note wiped them. A run
    // that WAS a hard session keeps nothing. After an injury skip the strides go (§112 Am. 2 addendum). A moved session with
    // no id cannot be told from the one whose slot it took, so nothing is carried over.
    const sameRun = isRun(was) && (!!s.id || p.trigger.type !== 'session_reorder')
    const kept = [...segments, ...(sameRun ? noteLines(was).filter(n => isFuellingLine(n) || (/strides/i.test(n) && !isInjurySkip(p))) : [])]
    if (kept.every(n => own.includes(n))) return s
    changed = true
    const rest = own.filter(n => !kept.includes(n) && !(s.lr_segment_pace && segmentPart(n))).slice(0, Math.max(0, 3 - kept.length))
    return { ...s, coach_notes: [...rest, ...kept].slice(0, 3) as unknown as [string, string?, string?] }
  })
  return changed ? { ...p, sessionsAfter } : p
}

/** `now` with `line` as its note, beside the prescribed lines (fuelling, strides, race-pace finish) `was` carried. */
export function withNoteBesidePrescribed(was: Session, now: Session, line: string): Session {
  const noted = { ...now, coach_notes: [line] as [string] }
  return keepPrescribedLines({ weekN: 0, trigger: { type: 'long_run_shortfall', detail: {} }, adjustmentType: 'reduce_volume', summary: '',
    sessionsBefore: [was], sessionsAfter: [noted], requiresConfirmation: true })?.sessionsAfter[0] ?? noted
}

export function checkAdjustmentTriggers(input: AdjustmentCheckInput): ProposedAdjustment | null {
  return keepPrescribedLines(proposeAdjustment(input))
}

function proposeAdjustment(input: AdjustmentCheckInput): ProposedAdjustment | null {
  // RESHAPE-FIX-WAVE1 (Defect 1, defensive): the entire engine assumes
  // `currentWeekSessions` is a 7-element array indexed mon=0 … sun=6.
  // Pre-fix, the caller used `Object.values(week.sessions).filter(Boolean)`
  // which silently returned arrays of variable length and arbitrary order
  // when plan_json had non-canonical key insertion order. Assert structure
  // at the boundary so a malformed week is loud, not silent. The route
  // builds this array via `DAY_ORDER.map(d => week.sessions[d])` and rest
  // days are stored as `{type:'rest', …}` not null, so a non-7 length OR
  // any nullish slot here indicates a data integrity defect upstream.
  if (input.currentWeekSessions.length !== 7) {
    throw new Error(
      `checkAdjustmentTriggers: currentWeekSessions must have 7 entries (mon→sun), got ${input.currentWeekSessions.length}`,
    )
  }
  for (let i = 0; i < 7; i++) {
    const s = input.currentWeekSessions[i] as { type?: unknown } | null | undefined
    if (s == null || typeof s.type !== 'string') {
      throw new Error(
        `checkAdjustmentTriggers: currentWeekSessions[${i}] (${DAY_ORDER[i]}) is not a valid session object`,
      )
    }
  }

  // Skip with reason — user-initiated, bypasses taper guard
  if (input.skipSignal) {
    if (input.adjustmentsThisWeek >= MAX_ADJUSTMENTS_PER_WEEK) return null
    return buildSkipAdjustment(input, input.skipSignal)
  }

  // Reorder — user-initiated, bypasses taper guard
  if (input.reorderSignal) {
    if (input.adjustmentsThisWeek >= MAX_ADJUSTMENTS_PER_WEEK) return null
    return buildReorderAdjustment(input, input.reorderSignal.fromDay, input.reorderSignal.toDay)
  }

  if (!guardCheck(input)) return null

  // Fatigue accumulation — highest priority automatic signal (§112).
  //
  // The predicate moved to `assessFatigueWindow`, the single owner: the window
  // was assembled in app/api/adjust-plan/route.ts and judged here, two halves of
  // one rule in two files. It now also counts a 'Too tired' SKIP as evidence —
  // a runner who could not START is reporting more cost than one who ran and
  // tagged Heavy — while requiring at least one logged session in the window.
  // Worn out with nothing left this week to ease: the load signals are still asked, a "fitter now" one is not.
  let wornOut = false
  const fatigued = !!input.recentFatigueRows && assessFatigueWindow(input.recentFatigueRows).fires
  if (fatigued) {
    if (input.offerPart === 'words') return buildFatigueWords(input)
    const fatigue = buildFatigueAdjustment(input, FATIGUE_ACCUMULATION_THRESHOLD)
    if (fatigue) return fatigue
    wornOut = true
  }

  // 🔴 LOG-OFFPLAN-01, AND THE SPLIT IS THE RULING. Coaching Board 2026-09-27.
  //
  // `acute_chronic_high` calls buildReduceVolumeAdjustment, which TRIMS easy and
  // long sessions ~15%. Whether it asks first is ADR-012's magnitude rule, not the
  // builder's `requiresConfirmation` (runAdjustmentEngine never reads it). Clause 2 forbids an off-plan run reaching it:
  // the runner's own extra easy run must not shrink next week without them
  // asking. The ratio therefore reads LINKED km only, exactly as before.
  //
  // `shadow_load` is the opposite and was ALREADY clause 2's shape before the
  // board met: buildShadowLoadAdjustment copies sessionsBefore into
  // sessionsAfter unchanged and says "Flagged — no auto-change applied". That is
  // "raises the observation, not the adjustment", so it reads the TOTAL.
  const totalKm = input.linkedKm + input.offPlanKm
  const ratio   = acuteChronicRatio(input.linkedKm, input.priorWeeksKm)
  const zdScore = zoneDisciplineScore(input.hrInZoneData)
  const zdDrift = zoneDriftScore(input.hrInZoneData)
  const shadow  = shadowLoadPct(totalKm, input.plannedKm)

  if (ratio >= LOAD_RATIO.watch) {
    const load = buildReduceVolumeAdjustment(input, ratio)
    if (load) return load
    wornOut = true
  }

  // Readiness signal — fires above zone_drift because it pre-empts the day.
  // Only triggers on quality/long; soften (not skip).
  if (
    input.readinessSignal
    && input.readinessSignal.hasBaseline
    && input.readinessSignal.softeningWarranted
    && isHardDayLabel(input.readinessSignal.sessionType)
  ) {
    // ⚠️ `null` means "nothing on that day could be eased", which is NOT the same as "no
    // readiness problem" — so fall through to the next trigger rather than returning null from
    // the whole function. See READINESS-LONG-DURATION-01 at the builder.
    const readiness = buildReadinessAdjustment(input, input.readinessSignal)
    if (readiness) return readiness
  }

  // §112 Am. 6: worn out in a build-up week with nothing left to cut. Ahead of the checks below, which may only observe.
  if (fatigued && inBuildUpRuns(input)) {
    const words = buildFatigueWords(input)
    if (words) return words
  }

  // §12 Amendment 1 / TRIGGER-AUDIT-01 — drift is DIRECTIONAL.
  //
  // This gated on `zoneDisciplineScore < 50`, the km-weighted mean of
  // `hr_in_zone_pct` — a BAND. §12 prescribes a CAP ("Easy runs are capped at the
  // top of Z2"), so running BELOW Z2 breaks no principle. Measured 2026-09-13:
  // 3 of 17 runs under that threshold were predominantly too EASY, and this
  // trigger then silently rewrote every easy/long coach note to "Easy sessions
  // trending hard" — telling the runner who had finally understood the product
  // the exact opposite of what they did.
  //
  // Same defect class as R30, fixed the same day, but R30 showed a CARD and this
  // one changes the PLAN. It keys on the same constant so the two surfaces can
  // never disagree about what drift is.
  if (zdDrift !== null && zdDrift > ZONE_DRIFT_ABOVE_CEILING_PCT) {
    return buildZoneDriftAdjustment(input, zdDrift)
  }

  if (shadow > SHADOW_LOAD_THRESHOLD_PCT) {
    return buildShadowLoadAdjustment(input, shadow)
  }

  if (input.efTrendPct !== null && input.efTrendPct < EF_DECLINE_THRESHOLD_PCT) {
    const decline = buildEFDeclineAdjustment(input, input.efTrendPct)
    if (decline) return decline
    wornOut = true
  }

  // ENGINE-02 — Long run shortfall (above EF decline; both are structural patterns).
  // Fires only when we have enough long run analysis history.
  if (input.recentLongRunAnalyses && input.recentLongRunAnalyses.length >= LONG_RUN_SHORTFALL_CONSECUTIVE) {
    const shortfall = buildLongRunShortfallAdjustment(input)
    if (shortfall === 'nothing_to_cut') wornOut = true
    else if (shortfall) return shortfall
  }

  // ENGINE-01 — Fitness signal: consistently fast quality sessions with controlled HR.
  // Lowest priority automatic signal — informational, no session changes.
  // Only fires when we have enough quality session history and the plan is established.
  if (
    !wornOut &&
    input.recentQualityAnalyses &&
    input.recentQualityAnalyses.length >= FITNESS_SIGNAL_SESSION_THRESHOLD &&
    (input.weeksIntoPlan ?? input.currentWeekN) >= FITNESS_SIGNAL_MIN_PLAN_WEEKS
  ) {
    const fitness = buildFitnessSignalAdjustment(input)
    if (fitness) return fitness
  }

  // RPE disconnect — lowest priority automatic signal, fires only when no Strava HR data
  if (
    input.rpeSignal &&
    input.rpeSignal.rpe >= RPE_DISCONNECT_THRESHOLD &&
    (input.rpeSignal.sessionType === 'easy' || input.rpeSignal.sessionType === 'long') &&
    zdScore === null  // only fire when we have no HR data to tell the same story
  ) {
    return buildRpeDisconnectAdjustment(input, input.rpeSignal.rpe, input.rpeSignal.sessionType)
  }

  return null
}

/** Hard guards — no adjustment if any fails. */
// TRIGGER-BACKTEST-02 review — EXPORTED for the same reason. The backtest counted a week's
// inputs as "present" without asking whether any detector RAN on it, so the last
// `TAPER_PROTECTION_WEEKS + 1` weeks of every plan and every taper week were tallied as
// "present, threshold never crossed" when the guard had returned before any threshold was
// read. Late weeks are exactly where `fatigue_accumulation` becomes present.
export function guardCheck(input: AdjustmentCheckInput): boolean {
  if (input.adjustmentsThisWeek >= MAX_ADJUSTMENTS_PER_WEEK) return false
  const weeksRemaining = input.totalWeeks - input.currentWeekN
  if (weeksRemaining <= TAPER_PROTECTION_WEEKS) return false
  if (input.currentPhase === 'taper') return false
  return true
}

/**
 * WATCHED-SIGNALS-DISCLOSURE-01 — does this proposal change any session at all?
 * `shadow_load` copies `sessionsBefore` into `sessionsAfter` unchanged (an observation, not an
 * adjustment), and it auto-applies because an empty diff is low magnitude. Announcing that as
 * "Plan's been shifted." is a claim the plan contradicts.
 */
export function changesSessions(p: Pick<ProposedAdjustment, 'sessionsBefore' | 'sessionsAfter'>): boolean {
  return JSON.stringify(p.sessionsBefore) !== JSON.stringify(p.sessionsAfter)
}

// ─── Builders ────────────────────────────────────────────────────────────────

/** Once a week (§112 Am. 2). The long run carries its own mark; what else a build-up week was cut for is on its record. */
const alreadyEased = (input: AdjustmentCheckInput, trigger: AdjustmentTrigger['type']): boolean =>
  !!input.plan?.weeks.find(w => w.n === input.currentWeekN)?.eased_from?.why.some(t => t === trigger || t === 'unknown')

/** Outside a build-up block this note is the only record that the easy runs alone were shortened: neither worn-out nor load cuts them again that week. */
const FATIGUE_EASY_NOTE = 'Shortened: fatigue accumulating. Easy pace, less load.'
const easyRunsEased = (input: AdjustmentCheckInput) => input.currentWeekSessions.some(s => noteLines(s).includes(FATIGUE_EASY_NOTE))

/** The founder's words (§112 Am. 6). */
const HEAVY_IN_A_ROW = 'Three heavy sessions in a row.'
export const FATIGUE_WORDS = `${HEAVY_IN_A_ROW} Check sleep, food and stress before you blame the running. If you're still worn out, skip a run. If you feel ill, don't run at all.`
const FATIGUE_WORDS_NOTE = "Still worn out? Skip this one. It's fine."
const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const

/** A build-up week of runs, walk-run weeks excepted: those are not ruled (§117). */
const inBuildUpRuns = (input: AdjustmentCheckInput) =>
  input.plan?.weeks.find(w => w.n === input.currentWeekN)?.phase === 'base_build' && !input.currentWeekSessions.some(s => s.walk_run_level)

/** §112 Am. 6: a build-up week with no long run and no hard session, so the usual easing has nothing to cut. */
const isEqualRunWeek = (input: AdjustmentCheckInput) =>
  inBuildUpRuns(input) && input.currentWeekSessions.some(isEasyRun) && !input.currentWeekSessions.some(s => isLongRun(s) || isQualitySession(s))

/** Has the day this session is on now passed? */
const dayGone = (input: AdjustmentCheckInput, i: number) => (input.dayOf?.[i] ?? i) < (input.openFromIdx ?? input.todayIdx ?? 0)

/** The runs that may become the rest day, the next one still to do first. A run already shortened this week is not cut again (Am. 5). */
export function restDayChoices(input: AdjustmentCheckInput): number[] {
  if (!isEqualRunWeek(input)) return []
  // Done or still to do. A run skipped, or missed with nothing logged, is not one the week holds.
  const held = (i: number) => input.settledDays?.includes(i) ? !input.skippedDays?.includes(i) : !dayGone(input, i)
  const runs = input.currentWeekSessions.flatMap((s, i) => isEasyRun(s) && held(i) ? [i] : [])
  if (runs.length < FATIGUE_DAY_OFF_MIN_RUNS) return []
  // The plan files a moved run under its old day, so naming it would name the wrong one; nor is a day off one with a second run on it.
  return runs.filter(i => i >= (input.todayIdx ?? 0) && !input.settledDays?.includes(i) && (!input.dayOf || dayIsItsOwn(input.currentWeekSessions, input.dayOf, i)) && !input.currentWeekSessions[i].trimmed)
}

/** A run this week already says it was cut or swapped for fatigue: the runner has had their answer. */
const easedForFatigue = (input: AdjustmentCheckInput) =>
  input.currentWeekSessions.some(s => noteLines(s).some(n => /^Shortened: fatigue accumulating|consecutive heavy sessions/.test(n)))

/** The worn-out advice is already on this week's runs. */
export const fatigueWordsSaid = (input: AdjustmentCheckInput) => input.currentWeekSessions.some(s => noteLines(s).includes(FATIGUE_WORDS_NOTE))

/** Worn out, and no change fits: the advice, and a line on each run still to do. Once a week. */
function buildFatigueWords(input: AdjustmentCheckInput): ProposedAdjustment | null {
  const sessions = input.currentWeekSessions
  if (alreadyEased(input, 'fatigue_accumulation') || easedForFatigue(input) || fatigueWordsSaid(input)) return null
  const open = (s: Session, i: number) => (isEasyRun(s) || isLongRun(s)) && !dayGone(input, i) && !input.settledDays?.includes(i)
  // A run with a full set of notes keeps them all: advice never pushes a coaching line out.
  const noted = (s: Session, i: number) => open(s, i) && noteLines(s).length < 3
  if (!sessions.some(open)) return null
  return {
    weekN:          input.currentWeekN,
    trigger:        { type: 'fatigue_accumulation', detail: { consecutiveCount: FATIGUE_ACCUMULATION_THRESHOLD, threshold: FATIGUE_ACCUMULATION_THRESHOLD, words_only: true } },   // told apart from a cut in the ledger
    adjustmentType: 'flag_for_review',
    summary:        FATIGUE_WORDS,
    wordsOnly:      true,
    sessionsBefore: sessions.map(s => ({ ...s })),
    sessionsAfter:  sessions.map((s, i) => noted(s, i) ? { ...s, coach_notes: [FATIGUE_WORDS_NOTE, ...noteLines(s)] as [string, string?, string?] } : { ...s }),
    requiresConfirmation: false,
  }
}

/** What an easing shortened, for the sentence that says so. `all` = every easy run still to do, and the long run if it was cut. */
function cutOf(before: readonly Session[], after: readonly Session[], settled: ReadonlySet<number>) {
  const is = (i: number) => after[i] !== before[i]
  const long = before.some((s, i) => isLongRun(s) && is(i))
  return { count: before.filter((_, i) => is(i)).length, long, all: before.every((s, i) => settled.has(i) || s.type !== 'easy' || isLongRun(s) || is(i)) }
}

function buildReduceVolumeAdjustment(input: AdjustmentCheckInput, ratio: number): ProposedAdjustment | null {
  if (alreadyEased(input, 'acute_chronic_high') || easyRunsEased(input)) return null
  const sessions       = input.currentWeekSessions
  const sessionsBefore = sessions.map(s => ({ ...s }))
  const withoutLong    = input.offerPart === 'without_long'
  const sessionsAfter  = easeRuns(sessions, {
    factor: LOAD_TRIM_FACTOR, runs: withoutLong ? 'easy' : 'long_and_easy', plan: input.plan, settled: new Set(input.settledDays ?? []),
    markSoftened: input.offerPart === 'resumes' && !input.injurySkipThisWeek,
    note: () => null,   // the run keeps its own notes, as this trim always did
  })
  if (sessionsAfter.every((s, i) => s === sessions[i])) return null
  const cut = cutOf(sessions, sessionsAfter, new Set(input.settledDays ?? []))
  return {
    weekN:          input.currentWeekN,
    trigger:        { type: 'acute_chronic_high', detail: { ratio, threshold: LOAD_RATIO.watch } },
    adjustmentType: 'reduce_volume',
    summary:        `Load ratio ${ratio.toFixed(2)}x. Trimmed ${cut.all ? `${cut.long ? 'easy/long' : 'easy'} sessions` : `${cut.count} of the remaining runs`} ~15% to protect recovery.`,
    sessionsBefore,
    sessionsAfter,
    requiresConfirmation: ratio >= LOAD_RATIO.flag,
  }
}

/**
 * §12 Amendment 2 (`ADJUST-SESSIONDAY-PREFIX-01`, Coaching Board 2026-10-15) —
 * THE DRIFT NOTE CARRIES THE CEILING, NOT JUST THE INSTRUCTION.
 *
 * ✋ Sims at the sitting: *"a note that says 'slow down' is `listen to your body`
 * wearing a prescription's clothes. It tells her the outcome was wrong without
 * telling her what to do differently."* A ceiling she can run to beats an
 * instruction to ease off.
 *
 * ⚠️ IT CITES THE SESSION'S OWN `hr_target` AND NEVER RE-DERIVES ONE. The engine
 * already resolved that string for this runner's active zone method (Karvonen
 * where RHR exists, %MaxHR otherwise — §14), and ADR-015 owns every display
 * string. A second computation of the same ceiling here is how
 * `zoneDisciplineScore` and `zoneDriftScore` came to disagree in the first place.
 *
 * ⚠️ NO EM DASH — this is a sentence a runner reads (`brand.md` § Punctuation,
 * guarded by `noEmDashApp.test.ts`).
 *
 * Falls back to the original wording when a session carries no `hr_target`, which
 * is every HR-less plan: an iPhone-only runner with no watch gets no HR targets at
 * all (ADR-011 §5), and telling them to hold a number they cannot see would be
 * worse than the generic line.
 */
const ZONE_DRIFT_NOTE_GENERIC = 'Zone 2 only. HR ceiling enforced: if HR climbs, slow down.'

export function zoneDriftNote(session: Session): string {
  const target = (session as { hr_target?: string }).hr_target?.trim()
  return target
    ? `Zone 2 ceiling: keep HR ${target}. If it climbs, slow down.`
    : ZONE_DRIFT_NOTE_GENERIC
}

/**
 * MARKETING-NOTE-COPY-MATCH-01 (2026-10-16) — the zone-drift note this session carries,
 * or null. Identified by being EXACTLY what `zoneDriftNote` writes (or the pre-§12-Am.2
 * generic form), never by a word in it: the homepage's `WhenItNotices` used to find the
 * session with `coach_notes[0].includes('ceiling')`, so rewording the note or appending it
 * after another one would have emptied a live section silently.
 */
export function zoneDriftNoteOf(session: Session): string | null {
  const notes = (session.coach_notes ?? []).filter(Boolean) as string[]
  const own = zoneDriftNote(session)
  return notes.find(n => n === own || n === ZONE_DRIFT_NOTE_GENERIC) ?? null
}

function buildZoneDriftAdjustment(input: AdjustmentCheckInput, driftPct: number): ProposedAdjustment {
  const sessions       = input.currentWeekSessions
  const sessionsBefore = sessions.map(s => ({ ...s }))
  const sessionsAfter  = sessions.map(s => {
    if (s.type === 'easy' || isLongRun(s)) {
      // TRIGGER-AUDIT-01 — APPEND, do not clobber. This assigned a fresh
      // single-element array, destroying whatever the engine had already
      // prescribed on that session: §24e's ultra fuelling cue, §96's overdo
      // cue, §80's time-on-feet note. A silent auto-applied adjustment was
      // deleting coaching the board had ruled on.
      const existing = (s.coach_notes ?? []).filter(Boolean) as string[]
      // §12 Am.2 — the note is per-session now, because the ceiling it cites is.
      // De-dupe still checks the GENERIC form too: a plan adjusted before Am.2
      // carries that wording, and appending the new one beside it would tell the
      // runner the same thing twice.
      const note = zoneDriftNote(s)
      if (existing.includes(note) || existing.includes(ZONE_DRIFT_NOTE_GENERIC)) return { ...s }
      const merged = [...existing, note].slice(-3)
      return { ...s, coach_notes: merged as [string, string?, string?] }
    }
    return { ...s }
  })
  return {
    weekN:          input.currentWeekN,
    trigger:        { type: 'zone_drift', detail: { driftPct, threshold: ZONE_DRIFT_ABOVE_CEILING_PCT } },
    adjustmentType: 'flag_for_review',
    summary:        `${driftPct}% of your easy running sat above its zone ceiling. HR ceiling reinforced.`,
    sessionsBefore,
    sessionsAfter,
    requiresConfirmation: false,
  }
}

function buildShadowLoadAdjustment(input: AdjustmentCheckInput, shadowPct: number): ProposedAdjustment {
  const sessions       = input.currentWeekSessions
  const sessionsBefore = sessions.map(s => ({ ...s }))
  const sessionsAfter  = sessions.map(s => ({ ...s }))
  return {
    weekN:          input.currentWeekN,
    trigger:        { type: 'shadow_load', detail: { shadowPct, threshold: SHADOW_LOAD_THRESHOLD_PCT } },
    adjustmentType: 'flag_for_review',
    // 🔴 BRAND-EMDASH-LIB-01 — WAS "Flagged — no auto-change applied." `brand.md` (founder,
    // 2026-09-11): no em dash in a sentence the runner READS, and this is read. Two siblings
    // at :439 and :796 carried the same mark and were repunctuated with it.
    // ⚠️ `noEmDashApp.test.ts` guards `components/` and `app/dashboard/` only, so every
    // string in `lib/coaching/` is OUTSIDE its population — the engine could write an em
    // dash into the runner's screen and no guard could see it. `watchedSignals.test.ts`
    // asserts the rule for its own strings; the general case stays open as the item.
    summary:        `Actual load ${Math.round(shadowPct)}% above plan. Flagged, no auto-change applied.`,
    sessionsBefore,
    sessionsAfter,
    requiresConfirmation: true,
  }
}

function buildEFDeclineAdjustment(input: AdjustmentCheckInput, efTrend: number): ProposedAdjustment | null {
  const sessions       = input.currentWeekSessions
  const sessionsBefore = sessions.map(s => ({ ...s }))

  if (input.currentPhase === 'peak') {
    const sessionsAfter = sessions.map(s => {
      if (isQualitySession(s)) {
        return { ...s, coach_notes: [`EF trending down ${Math.abs(Math.round(efTrend))}%. Stay disciplined: peak phase.`] as [string] }
      }
      return { ...s }
    })
    return {
      weekN:          input.currentWeekN,
      trigger:        { type: 'ef_decline', detail: { efTrend, threshold: EF_DECLINE_THRESHOLD_PCT, phase: 'peak' } },
      adjustmentType: 'flag_for_review',
      summary:        `Aerobic efficiency down ${Math.abs(Math.round(efTrend))}%. Peak phase, so this is a coach note only.`,
      sessionsBefore,
      sessionsAfter,
      requiresConfirmation: true,
    }
  }

  const settled = new Set(input.settledDays ?? [])
  if (!sessions.some((s, i) => isQualitySession(s) && !settled.has(i))) return null
  const sessionsAfter = sessions.map((s, i) => {
    if (isQualitySession(s) && !settled.has(i)) {
      return swapToEasy(s, i, sessions, input.currentWeekN, ['Swapped to easy: aerobic efficiency trending down.'], input.plan)
    }
    return { ...s }
  })
  return {
    weekN:          input.currentWeekN,
    trigger:        { type: 'ef_decline', detail: { efTrend, threshold: EF_DECLINE_THRESHOLD_PCT } },
    adjustmentType: 'swap_session',
    summary:        `Aerobic efficiency down ${Math.abs(Math.round(efTrend))}%. Quality swapped to easy.`,
    sessionsBefore,
    sessionsAfter,
    requiresConfirmation: true,
  }
}

/**
 * §112 Am. 2. `input.offerPart` is the part of the easing to build: the engine asks for the whole first, and for a part
 * only when the whole breaks a rule; `smaller` is half the usual cut (§116 Am. 17). A long run already softened this week is not cut a second time.
 */
function buildFatigueAdjustment(input: AdjustmentCheckInput, consecutiveCount: number): ProposedAdjustment | null {
  if (alreadyEased(input, 'fatigue_accumulation') || easyRunsEased(input)) return null
  const sessions       = input.currentWeekSessions
  const sessionsBefore = sessions.map(s => ({ ...s }))
  const equal   = isEqualRunWeek(input)
  // §112 Am. 6: a build-up week of equal runs gives up one run; only when none can go are they shortened.
  const restDay = equal && !input.offerPart ? input.restDay ?? restDayChoices(input)[0] : undefined
  if (restDay != null) return {
    weekN:          input.currentWeekN,
    trigger:        { type: 'fatigue_accumulation', detail: { consecutiveCount, threshold: FATIGUE_ACCUMULATION_THRESHOLD, rest_day: DAY_ORDER[restDay] } },   // another day is another offer
    adjustmentType: 'extend_recovery',
    summary:        `${HEAVY_IN_A_ROW} ${DAY_NAMES[restDay]}'s run becomes a rest day. The plan carries on next week.`,
    sessionsBefore,
    sessionsAfter:  sessions.map((s, i) => i === restDay ? restSession() : { ...s }),
    requiresConfirmation: true,
  }
  const offer   = equal ? 'without_long' : input.offerPart ?? 'whole'
  const passed  = equal ? DAY_ORDER.map((_, i) => i).filter(i => dayGone(input, i)) : []
  const settled = new Set([...(input.settledDays ?? []), ...passed])
  // The long run is trimmed first: a swapped run is sized against the long run the week will actually hold (§9).
  const long = sessions.findIndex(s => isLongRun(s))
  const trimmed = offer === 'swap' || sessions[long]?.trimmed ? [...sessions] : offer === 'without_long' ? easeRuns(sessions, {
    factor: FATIGUE_SOFTENING_LONG_RUN_PCT, runs: 'easy', plan: input.plan, settled, note: () => FATIGUE_EASY_NOTE,
  }) : easeRuns(sessions, {
    factor: offer === 'smaller' ? (1 + FATIGUE_SOFTENING_LONG_RUN_PCT) / 2 : FATIGUE_SOFTENING_LONG_RUN_PCT, runs: 'long', plan: input.plan, settled, markSoftened: offer !== 'as_set',
    note: s => isLongRun(s) ? 'Shortened: fatigue accumulating. Same aerobic stimulus, less load.' : 'Shortened to stay well under the long run. Easy pace, less load.',
  })
  const swaps = (s: Session, i: number) => offer !== 'trim' && isQualitySession(s) && !settled.has(i)
  const cutLong = long >= 0 && trimmed[long] !== sessions[long]
  const share = !cutLong ? null : sessions[long].distance_km != null ? trimmed[long].distance_km! / sessions[long].distance_km! : trimmed[long].duration_mins! / sessions[long].duration_mins!
  const said = [
    sessions.some(swaps) && 'Quality swapped to easy',
    cutLong && share != null && `long run trimmed ${Math.round((1 - share) * 100)}%`,
    trimmed.some((s, i) => i !== long && s !== sessions[i]) && (cutLong ? 'easy runs shortened to match' : 'easy runs shortened, long run left as it was'),
  ].filter(Boolean).join('; ')
  if (!said) return null
  const sessionsAfter = trimmed.map((s, i) => swaps(s, i)
    ? swapToEasy(s, i, trimmed, input.currentWeekN,
        [`Swapped to easy: ${consecutiveCount} consecutive heavy sessions. Let the adaptation catch up.`], input.plan)
    : { ...s })
  return {
    weekN:          input.currentWeekN,
    trigger:        { type: 'fatigue_accumulation', detail: { consecutiveCount, threshold: FATIGUE_ACCUMULATION_THRESHOLD, days: DAY_ORDER.filter((_, i) => trimmed[i] !== sessions[i] || (sessions[i] && swaps(sessions[i], i))) } },   // a cut to other runs is another offer
    adjustmentType: sessions.some(swaps) ? 'swap_session' : 'reduce_volume',
    summary:        equal ? `${HEAVY_IN_A_ROW} ${cutOf(sessions, trimmed, settled).all ? 'The' : 'Some of the'} runs left this week are shorter.` : `${consecutiveCount} consecutive heavy sessions. ${said[0].toUpperCase()}${said.slice(1)}.`,
    sessionsBefore,
    sessionsAfter,
    requiresConfirmation: true,
  }
}

/**
 * Trigger 5: RPE disconnect.
 * RPE ≥ 8 on an easy/long session when no Strava HR data is available.
 * Adds Zone 2 ceiling reminder to upcoming easy sessions — no structural change.
 */
function buildRpeDisconnectAdjustment(input: AdjustmentCheckInput, rpe: number, sessionType: string): ProposedAdjustment {
  const sessions       = input.currentWeekSessions
  const sessionsBefore = sessions.map(s => ({ ...s }))
  const sessionsAfter  = sessions.map(s => {
    if (s.type === 'easy' || isLongRun(s)) {
      return {
        ...s,
        coach_notes: [`RPE ${rpe} on ${sessionType} run. Keep HR in Zone 2. If it felt hard, it was too hard.`] as [string],
      }
    }
    return { ...s }
  })
  return {
    weekN:          input.currentWeekN,
    trigger:        { type: 'zone_drift', detail: { rpe, sessionType, source: 'rpe_disconnect' } },
    adjustmentType: 'flag_for_review',
    summary:        `RPE ${rpe} on ${sessionType} run. Zone 2 reminder added to remaining easy sessions.`,
    sessionsBefore,
    sessionsAfter,
    requiresConfirmation: false,
  }
}

/**
 * Pre-session readiness adjustment.
 * Composite of RHR / HRV / sleep deviations from 14-day baseline. Soften only —
 * never auto-skip. Coach copy uses BRAND.voiceAnchor ("Hold the zone.") because
 * this is the moment that tests the user's commitment to zone discipline.
 */
function buildReadinessAdjustment(
  input: AdjustmentCheckInput,
  signal: NonNullable<AdjustmentCheckInput['readinessSignal']>,
): ProposedAdjustment | null {
  const sessions       = input.currentWeekSessions
  const sessionsBefore = sessions.map(s => ({ ...s }))

  const reasons: string[] = []
  if (signal.isElevatedRHR)      reasons.push('resting HR up')
  if (signal.isLowHRV)           reasons.push('HRV down')
  if (signal.isShortSleep)       reasons.push('short sleep')
  if (signal.isPoorSleepQuality) reasons.push('deep sleep low')
  const reasonStr = reasons.join(' + ')

  // 🔴 READINESS-WRONG-DAY-01 (2026-10-17) — ONLY the session on `signal.sessionDay` changes.
  // This used to rely on a COMMENT: "the caller passes only today's session, so this map
  // only modifies the target by construction". That stopped being true twice over: the
  // engine's 7-entry guard (RESHAPE-FIX-WAVE1, 2026-06-26) made a one-session input THROW,
  // which killed every readiness ease for four months, and passing the full week (the
  // obvious repair) would have eased every quality session AND the long run in the week.
  // The target is now selected by day, here, where the edit happens.
  const target = DAY_ORDER.indexOf(signal.sessionDay as (typeof DAY_ORDER)[number])
  const sessionsAfter = sessions.map((s, i) => {
    if (i !== target) return { ...s }
    if (isQualitySession(s)) {
      return {
        ...swapToEasy(s, i, sessions, input.currentWeekN,
          [`${BRAND.voiceAnchor} Recovery signals are off (${reasonStr}). Easy day instead: the quality is on the bench.`], input.plan),
        eased_for: 'recovery' as const,   // READINESS-SURFACE-01 — the "Eased for recovery" mark
      }
    }
    // 🔴 READINESS-LONG-DURATION-01 (2026-11-10) — SCALE WHICHEVER ANCHOR THE SESSION CARRIES.
    // This read `isLongRun(s) && s.distance_km` and fell through to `{ ...s }` otherwise, so a
    // warranted ease on a duration-anchored long run returned the session UNCHANGED — and
    // **86.8% of a beginner's long runs have no `distance_km`** (21,916 of 25,250 generated;
    // intermediate and experienced are 0%). `SESSION-KM-01/02`'s class: the rule and the code
    // that applies it were blind to the same cohort.
    //
    // 🔴 AND THE SECOND DEFECT IN THESE THREE LINES IS THE LARGER ONE. Measured over 48,221
    // generated long runs: `distance_km` present without `duration_mins` **never happens**
    // (0 cases), while **34,264 carry BOTH**. The old code cut the distance and left the
    // duration alone, so on 71% of eased long runs the runner saw a trimmed distance beside
    // the full original duration — two fields describing one session, one of them updated.
    // The engine derives duration FROM distance (`distance × easy pace`), so both must move.
    if (isLongRun(s)) {
      // 🔑 SCALE-SESSION-OWNER-01 — the third of three hand-written copies, now one owner.
      // No floor here, by design: this softens a single session by a fixed share (§59) rather
      // than re-anchoring a week, so `MIN_SESSION_DISTANCE_KM` is not the governing quantity.
      const eased = scaleSessionAnchors(s, READINESS.LONG_RUN_SOFTEN_PCT, { kmPrecision: 0.1 })
      if (eased !== s) {
        return {
          ...eased,
          eased_for: 'recovery' as const,
          trimmed: true as const,
          // The day's own ease may follow a weekly cut. The planned size stays the planned size (§45 Am. 4).
          ...(s.softened_to != null && { softened_to: s.softened_to * (s.distance_km != null ? eased.distance_km! / s.distance_km : eased.duration_mins! / s.duration_mins!) }),
          coach_notes: [`${BRAND.voiceAnchor} Trimmed today (${reasonStr}). Body's not ready for the full distance.`] as [string],
        }
      }
      // ⚠️ A long run with NEITHER anchor: 0 of 48,221 generated, so this is a guard and not a
      // feature. It falls through deliberately, and the summary below reads what CHANGED, so
      // an unreachable case cannot make the engine claim a trim it did not perform.
    }
    return { ...s }
  })

  // 🔴 THE CLAIM MUST COME FROM THE COMPUTATION, NOT FROM THE SIGNAL. `adjustmentType` and
  // `summary` were derived from `signal.sessionType === 'long'`, independently of whether the
  // edit above happened — so a beginner whose long run was left untouched was still told
  // **"Long run trimmed 15%."**, with no `eased_for` mark to match it. The session said one
  // thing and the summary said another; the summary was the one the runner read.
  //
  // ⚠️ AND AN ADJUSTMENT THAT CHANGED NOTHING IS NOT AN ADJUSTMENT. Returning `null` rather
  // than inventing a third runner-facing sentence for a case that is 0 of 48,221 generated long
  // runs: no new copy, honest semantics, and — the reason it is structural rather than tidy —
  // **it is what makes the claim testable.** With the summary merely derived from `easedTarget`,
  // the discriminating case was unreachable, so reverting the summary alone left every arm
  // green. A guard whose failure cannot be constructed is not a guard.
  const easedTarget = target >= 0 && sessionsAfter[target]?.eased_for === 'recovery'
  if (!easedTarget) return null
  const trimmedLongRun = signal.sessionType === 'long'
  const adjustmentType: AdjustmentType = trimmedLongRun ? 'reduce_volume' : 'swap_session'
  const summary = trimmedLongRun
    ? `Recovery signals off (${reasonStr}). Long run trimmed ${Math.round((1 - READINESS.LONG_RUN_SOFTEN_PCT) * 100)}%.`
    : `Recovery signals off (${reasonStr}). Quality swapped to easy.`

  return {
    weekN:          input.currentWeekN,
    trigger:        { type: 'readiness_signal', detail: {
      sessionType:       signal.sessionType,
      sessionDay:        signal.sessionDay,
      isElevatedRHR:     signal.isElevatedRHR,
      isLowHRV:          signal.isLowHRV,
      isShortSleep:      signal.isShortSleep,
      isPoorSleepQuality: signal.isPoorSleepQuality,
    } },
    adjustmentType,
    summary,
    sessionsBefore,
    sessionsAfter,
    requiresConfirmation: true,
  }
}

/**
 * Trigger 2: Skip with reason.
 * Life got busy / Bad weather → propose make-up slot in remaining week.
 * Too tired → absorb (return null — no plan change).
 * Injury / illness → §21 content filter + volume reduction note.
 */
function buildSkipAdjustment(
  input: AdjustmentCheckInput,
  signal: NonNullable<AdjustmentCheckInput['skipSignal']>,
): ProposedAdjustment | null {
  const { reason, sessionType, sessionDay, weekSessionsByDay } = signal
  const sessions       = input.currentWeekSessions
  const sessionsBefore = sessions.map(s => ({ ...s }))

  // "Too tired" — absorb the skip, no plan change
  if (reason === 'Too tired') return null

  // "Life got busy" / "Bad weather" — find first free slot after the skipped day
  if (reason === 'Life got busy' || reason === 'Bad weather') {
    // 🔴 SKIP-MAKEUP-DAY-01 (found 2026-10-25 on the founder's plan): the first rest day after the skipped one was taken
    // whatever it was. It was a day he cannot train, and it had already passed (a Tuesday skip logged on the Sunday got
    // Wednesday). The make-up goes on a day the runner can train, that has not passed, or nowhere.
    const skippedIdx  = DAY_ORDER.indexOf(sessionDay as typeof DAY_ORDER[number])
    const blocked = new Set((signal.blockedDays ?? []).map(d => String(d).slice(0, 3).toLowerCase()))
    const from = Math.max(skippedIdx + 1, signal.earliestDayIdx ?? 0)
    const remainingDays = DAY_ORDER.slice(from).filter(d => !blocked.has(d))
    const freeDay = remainingDays.find(day => {
      const s = weekSessionsByDay[day]
      return !s || s.type === 'rest'
    })

    if (!freeDay) {
      // No free slot — absorb the skip, no plan change
      return null
    }

    // SKIP-MAKEUP-DAY-01 — the make-up IS the skipped session, moved: its distance, time, pace and heart rate. It was
    // built from nothing (no distance, no duration, no pace), so the plan prescribed an empty run. No skipped session
    // to copy means no make-up.
    const skipped = weekSessionsByDay[sessionDay]
    if (!skipped || skipped.type === 'rest') return null
    const { id: _id, ...skippedRest } = skipped as Session & { id?: string }
    const makeUpSession: Session = {
      ...skippedRest,
      label: `Make-up ${sessionType} run`,
      detail: 'Rescheduled from earlier this week. Keep the effort easy. This is a catch-up, not extra load.',
      // A copied race-pace finish keeps the lines that say how much of the run it is (LR-SEGMENT-UNDRAWN-01).
      coach_notes: ['Make-up session. Same effort as the original, no extra load.',
        ...(skipped.lr_segment_pace ? noteLines(skipped).filter(segmentPart) : [])] as [string, string?, string?],
    }
    // RESHAPE-FIX-WAVE1 (Defect 2): previously `[...sessionsAfter, makeUpSession]`
    // appended the make-up at array index 7. The apply loop in
    // `applyAdjustmentToPlan` only reads indices 0–6 (one slot per weekday),
    // so the make-up was silently dropped on every confirm. Write the
    // make-up INTO the freeDay slot — replacing the rest day the builder
    // already identified above as the only legitimate landing place.
    const freeDayIdx = DAY_ORDER.indexOf(freeDay as typeof DAY_ORDER[number])
    const sessionsAfter = sessions.map(s => ({ ...s }))
    sessionsAfter[freeDayIdx] = makeUpSession
    return {
      weekN:          input.currentWeekN,
      trigger:        { type: 'skip_with_reason', detail: { reason, sessionType, sessionDay, freeDay } },
      adjustmentType: 'reorder_sessions',
      summary:        `Skipped ${sessionType} (${reason.toLowerCase()}). Make-up slot found: ${freeDay}.`,
      sessionsBefore,
      sessionsAfter,
      requiresConfirmation: true,
    }
  }

  // "Injury / illness" — §21 content filter + volume reduction
  if (reason === 'Injury / illness') {
    // §21 content filter on the quality sessions, 15% off the runs still to do.
    const settled = new Set(input.settledDays ?? [])
    const withoutLong = input.offerPart === 'without_long'
    const eased = input.offerPart === 'words' ? [...sessions] : easeRuns(sessions, {
      factor: SKIP_INJURY_VOLUME_REDUCTION, runs: withoutLong ? 'easy' : 'long_and_easy', plan: input.plan, settled,
      note: () => 'Reduced: injury concern. If pain persists, skip and rest.',
    })
    const flags = (s: Session, i: number) => isQualitySession(s) && !settled.has(i)
    // Every run still to do, cut or not (§112 Am. 2, addendum). Read off the run as it was: the cut wrote its own note.
    const strided = (s: Session, i: number) => !settled.has(i) && s.type === 'easy' && withoutStrides(s) !== s
    // §112 Am. 5: a run this skip leaves at its length says so too. A flag, not a note: a run has three notes and they are prescription.
    const warned = (s: Session, i: number) => !settled.has(i) && (isRunSessionType(s.type) || s.type === 'recovery') && !isQualitySession(s) && !s.injury_flag
      && eased[i] === s && !noteLines(s).some(n => /injury concern/i.test(n))
    const cut = cutOf(sessions, eased, settled)
    // A run moved to later this week keeps its old day here, so an earlier one is marked too, but is not by itself a reason for a card.
    // One day of slack: the index is the UTC date, and west of it this evening is still the day before.
    const ahead = sessions.some((s, i) => i >= (signal.earliestDayIdx ?? 0) - 1 && warned(s, i))
    const said = [
      cut.count > 0 && (cut.all ? `Remaining ${cut.long ? 'sessions' : 'easy runs'} trimmed 15%` : `${cut.count} of the remaining runs trimmed 15%`),
      sessions.some(strided) && 'strides dropped',
      sessions.some(flags) && 'quality sessions flagged',
      cut.count === 0 && ahead && 'reminder added to the runs left this week',
    ].filter(Boolean).join('; ')
    if (!said) return null
    const sessionsAfter = eased.map((s, i) => flags(s, i)
      ? { ...s, coach_notes: ['Injury concern flagged. Keep effort controlled. No pushing through discomfort.'] as [string] }
      : strided(sessions[i], i) ? { ...withoutStrides(s), label: withoutStrides(sessions[i]).label } : { ...s })
      .map((s, i) => warned(sessions[i], i) ? { ...s, injury_flag: true as const } : s)
    // Every run already says so: there is nothing to confirm.
    if (JSON.stringify(sessionsAfter) === JSON.stringify(sessionsBefore)) return null
    return {
      weekN:          input.currentWeekN,
      trigger:        { type: 'skip_with_reason', detail: { reason, sessionType, sessionDay } },
      // Read off what changed: the card's sentence is written from this, and "reduced" would claim a cut that was not made.
      adjustmentType: cut.count > 0 ? 'reduce_volume' : 'flag_for_review',
      summary:        `Skipped due to injury concern. ${said[0].toUpperCase()}${said.slice(1)}.`,
      sessionsBefore,
      sessionsAfter,
      requiresConfirmation: true,
    }
  }

  return null
}

/**
 * §7: any two consecutive days that are both stressors (QUALITY-TYPE-NO-OWNER-01). `isHardDay` counts the long run
 * by ROLE and the §78 time trial; the set this replaced named `'long'`, which no session is ever typed, so the guard
 * never saw a long run. Exported so the rule is testable on its own.
 */
export function hasBackToBackHardDays(days: ReadonlyArray<Session | null | undefined>): boolean {
  for (let i = 1; i < days.length; i++) {
    if (isHardDay(days[i - 1]) && isHardDay(days[i])) return true
  }
  return false
}

/**
 * Trigger 1: Session reorder (move).
 * Checks §7 (hard/easy alternation) after the proposed move.
 * If the move creates back-to-back hard sessions, proposes a swap of the target day.
 * If the move is clean, proposes it directly.
 */
function buildReorderAdjustment(
  input: AdjustmentCheckInput,
  fromDay: string,
  toDay: string,
): ProposedAdjustment | null {
  const sessions       = input.currentWeekSessions
  const sessionsBefore = sessions.map(s => ({ ...s }))

  const fromIdx = DAY_ORDER.indexOf(fromDay as typeof DAY_ORDER[number])
  const toIdx   = DAY_ORDER.indexOf(toDay as typeof DAY_ORDER[number])
  if (fromIdx === -1 || toIdx === -1) return null

  // Simulate the move: swap sessions at fromDay and toDay positions
  // We work by index into DAY_ORDER against currentWeekSessions (which is ordered by plan day)
  const sessionsAfter = sessions.map(s => ({ ...s }))
  const fromSession   = sessionsAfter[fromIdx]
  const toSession     = sessionsAfter[toIdx]
  if (!fromSession) return null  // nothing to move

  // ADJUST-ENGINE-DEAD-01: the third hand-rolled copy of this object. Now the owner's.
  sessionsAfter[fromIdx] = toSession ?? restSession()
  sessionsAfter[toIdx]   = fromSession

  // §7 check: detect back-to-back hard sessions after the move
  const hardAdjacentViolation = hasBackToBackHardDays(sessionsAfter)

  // §64 check (PL-MOVE, Decision #4): the move must not eliminate the week's
  // only rest day. Reuses the shared `weekHasRestDay` helper that validatePlan
  // uses — single source of truth for the rule, two triggers calling it.
  const lostRestDayViolation =
    weekHasRestDay(sessions) && !weekHasRestDay(sessionsAfter)

  // §7 quality-long spacing check. Same shared helper validatePlan calls at
  // generation time — Decision #4: one constitution, two triggers. Move that
  // brings a quality session within MIN_HOURS_BETWEEN_QUALITY_AND_LONG of the
  // long run is flagged. Counts ALL quality sessions in the week, not just
  // the moved one — the move can put another quality too close even if the
  // moved session isn't the long or quality.
  const minDaysQualLong = Math.ceil(GENERATION_CONFIG.MIN_HOURS_BETWEEN_QUALITY_AND_LONG / 24)
  const spacingViolations = findQualityLongSpacingViolations(sessionsAfter, minDaysQualLong)
  const qualityLongViolation = spacingViolations.length > 0

  const requiresConfirmation = hardAdjacentViolation || lostRestDayViolation || qualityLongViolation
  const moveLabel = `Moved ${fromSession.label ?? fromDay} to ${toDay}.`
  const issues: string[] = []
  if (hardAdjacentViolation) issues.push('back-to-back hard sessions')
  if (lostRestDayViolation)  issues.push('no rest day this week')
  if (qualityLongViolation)  issues.push('quality too close to the long run')
  const summary = issues.length
    ? `${moveLabel} ${cap(issues.join(' + '))} : review carefully.`
    : `${moveLabel} Hard/easy alternation preserved.`

  return {
    weekN:          input.currentWeekN,
    trigger:        { type: 'session_reorder', detail: { fromDay, toDay, hardAdjacentViolation, lostRestDayViolation, qualityLongViolation } },
    adjustmentType: 'reorder_sessions',
    summary,
    sessionsBefore,
    sessionsAfter,
    requiresConfirmation,
  }
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

// ─── ENGINE-01: Fitness signal ────────────────────────────────────────────────
//
// Three-part pattern required before firing:
//   1. paceScore ≤ FITNESS_SIGNAL_PACE_SCORE_MAX — ran faster than target band
//   2. hrAboveCeilingPct ≤ FITNESS_SIGNAL_HR_CEILING_MAX — HR stayed controlled
//   3. No fatigue accumulation in the same window (checked upstream in checkAdjustmentTriggers)
//
// Not a plan adjustment — sessionsAfter = sessionsBefore.
// Action: flag_for_review → notification → ReshapeScreen shows benchmark CTA.
// Architecture note: all paces flow from VDOT. The right response to "plan is
// too conservative" is benchmark recalibration, not individual session hardening.
// TRIGGER-BACKTEST-02 review — the filter was INLINE and `triggerInputs.ts`'s `present` skipped
// it, so three analyses with `hrAboveCeilingPct: null` read as present and fired nothing. That
// field is absent on 22 of 97 live rows. One copy, read by the detector and by the harness.
export function fitnessQualifying(input: AdjustmentCheckInput) {
  return (input.recentQualityAnalyses ?? []).filter(a =>
    a.paceScore !== null &&
    a.paceScore <= FITNESS_SIGNAL_PACE_SCORE_MAX &&
    a.hrAboveCeilingPct !== null &&
    a.hrAboveCeilingPct <= FITNESS_SIGNAL_HR_CEILING_MAX
  )
}

function buildFitnessSignalAdjustment(input: AdjustmentCheckInput): ProposedAdjustment | null {
  const qualifying = fitnessQualifying(input)
  if (qualifying.length < FITNESS_SIGNAL_SESSION_THRESHOLD) return null

  const sessions       = input.currentWeekSessions
  const sessionsBefore = sessions.map(s => ({ ...s }))

  return {
    weekN:          input.currentWeekN,
    trigger:        {
      type: 'fitness_signal',
      detail: {
        qualifyingCount: qualifying.length,
        paceScoreThreshold: FITNESS_SIGNAL_PACE_SCORE_MAX,
        hrCeilingThreshold: FITNESS_SIGNAL_HR_CEILING_MAX,
      },
    },
    adjustmentType: 'flag_for_review',
    // Sessions unchanged — this is informational only.
    // The notification body (AI-generated via buildAdjustmentExplanationPrompt)
    // carries the coaching message; the ReshapeScreen CTA routes to benchmark update.
    summary:              `${qualifying.length} quality sessions ran ahead of target at controlled effort. Fitness may have moved, so a benchmark test is worth it.`,
    sessionsBefore,
    sessionsAfter:        sessionsBefore,
    // requiresConfirmation: true — nothing to auto-apply; this is informational.
    // pending status → "Kit noticed something." push (curiosity-gap framing) →
    // ReshapeScreen shows benchmark CTA. User decides whether to update zones.
    requiresConfirmation: true,
  }
}

// ─── ENGINE-02: Long run distance shortfall ───────────────────────────────────
//
// Pattern: LONG_RUN_SHORTFALL_CONSECUTIVE consecutive long runs at
// < LONG_RUN_SHORTFALL_COMPLETION_PCT of their planned distance.
// Response: reduce the current week's long run by LONG_RUN_SHORTFALL_REDUCE_PCT.
// Requires confirmation — this is a structural plan change.
//
// Distinct from fatigue_accumulation (which watches fatigue tags).
// Distinct from skip_with_reason (which fires on explicit user-initiated skips).
// Catches the silent pattern: sessions logged as complete but consistently cut short.
/**
 * Which axis is this long run's shortfall measured on? §66 Amendment 1.
 *
 * Distance when the session carried a distance (unchanged, and still the
 * majority). TIME when it did not — a duration-anchored long run has no
 * prescribed distance to fall short of, but it has a prescribed time, and §80
 * makes that time the prescription.
 *
 * ⚠️ Deliberately NOT a km figure derived from the session's pace band, even
 * though `sessionKmSelfPaced` would recover 100% of them. §80 expects walk
 * breaks on exactly this cohort and says time on feet accumulates whether or
 * not every step is running — so a runner who completes the full prescribed
 * time with walk breaks covers less ground than the band implies and would be
 * told they came up short against a number that never appeared in their plan.
 * §80: "a floor the runner believes they have failed is worse than no floor."
 */
// TRIGGER-BACKTEST-02 review (2026-11-09) — EXPORTED so `triggerInputs.ts` can ask the
// detector's OWN precondition instead of a copy of its outer gate. Code review found
// `present` counting raw `recentLongRunAnalyses` rows where the detector counts rows with a
// RESOLVABLE axis: a row with both axes null gave `present === true` and a `null` fire, so the
// harness printed "silent, threshold never crossed" for a week where nothing was tested. Live
// shape, not hypothetical — `plannedKm` falls back to `distance_km`, null on a
// duration-anchored long run, and load-minutes sit on 10 of 97 rows.
export function shortfallAxis(a: {
  actualKm: number | null; plannedKm: number | null
  actualMins?: number | null; plannedMins?: number | null
}): { actual: number; planned: number } | null {
  if (a.plannedKm != null && a.plannedKm > 0 && a.actualKm != null) {
    return { actual: a.actualKm, planned: a.plannedKm }
  }
  if (a.plannedMins != null && a.plannedMins > 0 && a.actualMins != null && a.actualMins > 0) {
    return { actual: a.actualMins, planned: a.plannedMins }
  }
  return null
}

/** `nothing_to_cut`: the pattern is there and this week's long run is done or already cut. Not "no pattern". */
function buildLongRunShortfallAdjustment(input: AdjustmentCheckInput): ProposedAdjustment | 'nothing_to_cut' | null {
  const analyses = (input.recentLongRunAnalyses ?? [])
    .map(a => ({ ...a, axis: shortfallAxis(a) }))
    .filter((a): a is typeof a & { axis: { actual: number; planned: number } } => a.axis !== null)
    .sort((a, b) => b.weekN - a.weekN) // most recent first

  // Need CONSECUTIVE weeks — check the most recent N long runs are in adjacent weeks
  if (analyses.length < LONG_RUN_SHORTFALL_CONSECUTIVE) return null
  const recent = analyses.slice(0, LONG_RUN_SHORTFALL_CONSECUTIVE)

  // Verify they're from consecutive (or near-consecutive) weeks
  const weekGap = recent[0].weekN - recent[recent.length - 1].weekN
  if (weekGap > LONG_RUN_SHORTFALL_CONSECUTIVE + 1) return null // gap too large — not consecutive

  // All N must be below the shortfall threshold
  // The same 82% on either axis. Parity by DEFAULT, not by measurement
  // (McMillan, recorded in §66 Amendment 1): a distance shortfall can mean "ran
  // out of road", a time shortfall means "stopped". No evidence supports a
  // second constant, and a second constant is a second thing to tune.
  const allShort = recent.every(a =>
    a.axis.actual < a.axis.planned * LONG_RUN_SHORTFALL_COMPLETION_PCT
  )
  if (!allShort) return null

  const sessions       = input.currentWeekSessions
  const sessionsBefore = sessions.map(s => ({ ...s }))
  // §66 Amendment 1 — THE SECOND GATE, and it was the one that would have made
  // the first fix cosmetic. This read `if (isLongRun(s) && s.distance_km)`, so
  // even a firing trigger no-opped on a duration-anchored session: the runner
  // got a confirmation tile promising a trim that changed nothing.
  //
  // The trim is applied on the axis the session is anchored on, with the SAME
  // percentage — §80, and the same pattern PEAK-LR-STEPBACK-MINUTES-01 uses for
  // §47's step-back. Writing a kilometre figure onto a duration-anchored session
  // would silently convert the runner's plan to an axis it has never spoken in.
  const sessionsAfter = easeRuns(sessions, {
    factor: LONG_RUN_SHORTFALL_REDUCE_PCT, runs: 'long', plan: input.plan, settled: new Set(input.settledDays ?? []),
    // §66's voice rule: lead with the change, frame it as alignment not punishment, leave the door open. A duration goes
    // through `formatDuration` (UNITS-DURATION-01); a distance is converted at the read (UNITS-PROSE-01).
    note: (_, s) => !isLongRun(s) ? 'Shortened to stay well under the long run. Easy pace.'
      : s.distance_km != null
        ? `Trimmed to ${s.distance_km}km. Long runs have been finishing short. Build back to full distance when ready.`
        : `Trimmed to ${formatDuration(s.duration_mins!) ?? `${s.duration_mins} min`}. Long runs have been finishing short. Build back to full time when ready.`,
  })
  if (sessionsAfter.every((s, i) => s === sessions[i])) return 'nothing_to_cut'

  const avgCompletion = Math.round(
    recent.reduce((sum, a) => sum + (a.axis.actual / a.axis.planned) * 100, 0) / recent.length
  )

  return {
    weekN:          input.currentWeekN,
    trigger:        {
      type: 'long_run_shortfall',
      detail: {
        consecutiveCount: LONG_RUN_SHORTFALL_CONSECUTIVE,
        avgCompletionPct: avgCompletion,
        threshold:        Math.round(LONG_RUN_SHORTFALL_COMPLETION_PCT * 100),
      },
    },
    adjustmentType:       'reduce_volume',
    summary:              `Long runs averaging ${avgCompletion}% completion over ${LONG_RUN_SHORTFALL_CONSECUTIVE} weeks. Prescription pulled back to match where you're actually finishing.`,
    sessionsBefore,
    sessionsAfter,
    requiresConfirmation: true,
  }
}

// ─── Validation helpers ───────────────────────────────────────────────────────

/** Validates that a proposed volume increase is within hard cap. */
export function validateVolumeIncrease(beforeKm: number, afterKm: number): boolean {
  if (beforeKm === 0) return true
  const pctIncrease = ((afterKm - beforeKm) / beforeKm) * 100
  return pctIncrease <= MAX_VOLUME_INCREASE_PCT
}

/** Validates quality session spacing (min 48hr gap between quality sessions). */
export function validateQualitySpacing(sessions: { type: string; scheduledDate: Date }[]): boolean {
  const qualitySessions = sessions
    .filter(s => isHardEffort(s))
    .sort((a, b) => a.scheduledDate.getTime() - b.scheduledDate.getTime())

  for (let i = 1; i < qualitySessions.length; i++) {
    const gapMs    = qualitySessions[i].scheduledDate.getTime() - qualitySessions[i - 1].scheduledDate.getTime()
    const gapHours = gapMs / (1000 * 60 * 60)
    if (gapHours < MIN_QUALITY_GAP_HOURS) return false
  }
  return true
}
