// FREE — infrastructure. ADR-027 B3 step 2 (ADR027-B3-VERIFIER): L5, the independent verifier.
//
// Re-implements the rules in the catalogue as fresh predicates over a finished plan. It must NOT wrap or
// call `validatePlan`, and it may share only what the HLD allows: rule data (the catalogue, the config) and
// the fixture-tested classification/measurement owners. `verifierIndependence.test.ts` enforces the import
// list, so a predicate cannot quietly reuse the planner's construction logic and inherit its blind spots.
//
// WATCH-ONLY. Nothing reads its output yet: `verifierAgreement.test.ts` compares it with `validatePlan`,
// rule by rule, on valid and deliberately broken plans. It replaces `validatePlan` as the gate only after
// every rule is ported and the founder signs off the cut-over (HLD B3 exit).

import type { Plan, Session, GeneratorInput } from '@/types/plan'
import type { RuleId } from '@/lib/engine/contracts/rule'
import type { RunnerProfile } from '@/lib/engine/contracts/profile'
import { RULES, rulesSkippedBy } from '@/lib/engine/catalogue/rules'
import { GENERATION_CONFIG, raceDistanceKey } from '@/lib/plan/generationConfig'
import { isLongRun, isShakeout, isSecondaryQuality, isQualitySession, isStructuredSession, isTimeTrial, isVo2maxSession, classifyStimulus, isHardEffort, workClassFor } from '@/lib/plan/sessionRole'
import { V1_SESSION_CATALOGUE } from '@/lib/plan/sessionCatalogueData'
import { checkParam } from '@/lib/engine/catalogue/checkParams'
import { strideCarrierDay, isDayAfterLongRun, hasHillRestrictingInjury } from '@/lib/plan/neuromuscular'
import { FUELLING_PRACTICE_NOTE, ULTRA_FUELLING_PREFIX } from '@/lib/plan/fuellingNotes'
import { isZ2CeilingCue } from '@/lib/plan/coachCues'
import { PLAN_SIGNATURES } from '@/lib/plan/planSignatures'
import { normaliseDays } from '@/lib/plan/days'
import { sessionKm, sessionKmSelfPaced, sessionKmOrZero, roundingAllowanceKm, weekEasyMinPerKm } from '@/lib/plan/sessionDistance'
import { hasInjuryKeyword, hasDeliveredCapInjury, hasVolumeCappedInjuryHistory, hasTendonOnsetHistory } from '@/lib/plan/injuryScope'
import { BENCHMARK_VDOT_MAX } from '@/lib/plan/benchmarkCheck'
import { parsePaceMidpoint } from '@/lib/plan/paceParse'
import { catalogueRowFor } from '@/lib/plan/catalogueLink'
import { SESSION_FORMAT } from '@/lib/plan/sessionFormat'
import { workAnchorsOf, goalPaceShapeWord, isV2Structure, StructureV2Schema } from '@/lib/plan/sessionStructureV2'
import { isEffortGovernedRow } from '@/lib/plan/hrBand'
import { zoneStringFromZoneKeys } from '@/lib/coaching/zoneRules'
import { quotesGoalPace, explainsWithholding } from '@/lib/plan/goalPaceReach'
import { COPY_CLAIMS_INTENSITY_NAMED, COPY_CLAIMS_INTENSITY_IMPLIED, COPY_CLAIMS_HARD, withoutNonClaimClauses } from '@/lib/plan/copyClaims'
import { weekIntensityFlags, isOverloadWeek } from '@/lib/plan/weekIntensityFlags'
import { planWeekCap } from '@/lib/plan/length'
import { calendarWeeksBetween } from '@/lib/dates'
import { PACE_FRACTIONS, fractionAtPace, paceGuide, racePace, bandForZoneLabel, zonesTouchedBy, zonesIn, bandForPaceAnchors, anchorBands, bandAround, fastEnd, FALLBACK_EASY_MIN_PER_KM, estimatedVdotForLevel, startVolume } from './formulas'

export type VerifierDay = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun'

/** §94 Am. 1 and Am. 3: what drove a delivered ramp. Ported from the old checker's message (ADR-027 B8), where
 *  attribution was McMillan's and Seiler's condition of approval: a long-run spike, a §100 trim hand-forward and a
 *  frequency step must not read as one thing. It never gates the finding. */
export type RampDriver = 'long_run' | 'trim_handforward' | 'frequency' | 'unattributed'

export interface VerifierFinding {
  rule_id: RuleId
  severity: 'error' | 'warn'
  /** The week's `n`, never its position (ARCH-ENG-015). Foundation weeks are n <= 0. */
  week: number
  day: VerifierDay | null
  detail: string
  /** The two weekly-ramp rules only: the rise and the cap they measured, which the runner's load note is written from
   *  (`lib/plan/loadResidualNote.ts`). Carried as numbers so the note never parses `detail`. */
  ramp?: { rise_pct: number; cap_pct: number; scope: 'week' | 'non_long'; driver?: RampDriver }
  /** How bad the breach is, each number larger for worse. A reshape that raises none of them has not made a new one. */
  breach?: number[]
}

export interface VerifyContext {
  /** The request the plan was built from, RAW. ⚠️ `validatePlan` first normalises it with the planner's
   *  `coherentGoal`; the verifier may not import that. A goal-dependent rule reads `profile.race.goal`
   *  (normalised) and NEVER `input.goal`. */
  input: GeneratorInput
  /** L1's view of the runner (B3 batch 4). A rule that needs the runner's LEVEL reads it here, never from
   *  the plan's own `meta`: checking a plan against the label the plan gave itself is circular.
   *  ⚠️ BUILD IT AS OF THE PLAN'S GENERATION DATE. §10's staleness ramp makes the level depend on the instant
   *  the profile is built, so a nightly run against an old plan (step 3) must not use "now". No ported rule
   *  reads the level: QUALITY-PER-WEEK, with the normalised goal from `profile.race.goal`. */
  profile: RunnerProfile
}

type Week = Plan['weeks'][number]
/** A predicate's finding. `severity` is set only by a rule whose severity is CONDITIONAL (its catalogue entry has a
 *  severity_note); every other rule takes the catalogue's. */
type Raw = Omit<VerifierFinding, 'severity'> & { severity?: 'error' | 'warn' }
type Predicate = (plan: Plan, ctx: VerifyContext) => Raw[]

const DAYS: readonly VerifierDay[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
const WEEKDAYS = new Set<VerifierDay>(['mon', 'tue', 'wed', 'thu', 'fri'])

/** Weeks the §9/§64 session rules govern: a maintenance or base-build week has its own rules. */
const governed = (w: Week) =>
  w.phase !== 'maintenance_restoration' && w.phase !== 'maintenance_base' && w.phase !== 'base_build'

/** A week's days in the plan's OWN key order, as `validatePlan` reads them: where a rule takes "the first"
 *  long run or race and a broken plan has two, the same one is chosen (measured: two rules disagreed in
 *  Mon–Sun order on the all-easy and all-race mutations). */
const daysOf = (w: Week) =>
  // EVERY key, as validatePlan walks them (code review): a session stored under a non-day key is still
  // checked by the rules that iterate entries. Day-specific logic (weekdays, ordering) treats it as none.
  Object.entries((w.sessions ?? {}) as Record<string, Session | undefined>)
    .map(([d, session]) => ({ day: d as VerifierDay, session }))
const running = (w: Week) =>
  daysOf(w).filter((x): x is { day: VerifierDay; session: Session } =>
    !!x.session && x.session.type !== 'strength' && x.session.type !== 'rest')

/**
 * §9's per-type floors, derived HERE from the config rather than through the planner's `sessionFloorsFor`.
 * A declared longest run lowers the long and easy floors so a returning runner is not floored above what
 * they have run; the floors are snapped DOWN to the distance grid the engine rounds to.
 */
function floors(longest: unknown) {
  const cfg = GENERATION_CONFIG.MIN_SESSION_DISTANCE_KM
  if (typeof longest !== 'number' || !Number.isFinite(longest) || longest < 0) return cfg
  const grid = GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM
  const down = (n: number) => Math.floor((n + 1e-9) / grid) * grid
  const long = down(Math.min(cfg.long, Math.max(longest, GENERATION_CONFIG.MIN_SESSION_DISTANCE_ABSOLUTE_KM)))
  return { ...cfg, long, easy: down(Math.min(cfg.easy, long / GENERATION_CONFIG.LONG_RUN_MIN_RATIO_VS_EASY)) }
}

/** The plan's own easy pace (min/km), read from its first main-week easy run with both anchors. */
function easyMinPerKm(plan: Plan): number | null {
  for (const w of plan.weeks) {
    if (w.n <= 0) continue
    for (const { session: s } of daysOf(w)) {
      if (!s || s.type !== 'easy' || isLongRun(s)) continue
      const mins = s.duration_mins, km = s.distance_km
      if (mins == null || km == null || !Number.isFinite(mins) || !Number.isFinite(km) || mins <= 0 || km <= 0) continue
      return mins / km
    }
  }
  return null
}

/** §9's session-size rules do not govern the race itself, a race-week easy run, or a shakeout. */
const sizeExempt = (w: Week, s: Session) => s.type === 'race' || (w.type === 'race' && s.type === 'easy') || isShakeout(s)

// ─── ADR027-B3-STRICT-01 / sitting C1 — THE RUNNER, NEVER THE PLAN'S LABEL FOR ITSELF ──────────
//
// `validatePlan` resolves the runner's level, goal, race distance and injury list from `plan.meta`
// — the plan's own description of the runner it was built for. Checking a plan against the label
// the plan gave itself is circular: a plan whose label disagrees with its runner passes, and the
// disagreement is the defect. The board ruled (C1, McMillan's order) that the verifier reads the
// RUNNER (the L1 profile, the request) and the DELIVERED sessions instead.
//
// 🔑 WHICH LEVEL, AND WHY IT IS NOT `assessed_intensity` EXCEPT ONCE. `levels.intensity` is
// `declared ?? assessedIntensity` — the level the PLANNER builds at, because §79 lets a
// declaration bind UPWARD on intensity. That is the right reading for every rule that asks "what
// shape should this plan have for this runner", which is all of them bar one. B4's
// `INV-PLAN-EARLY-ONSET-GATED` reads `levels.assessed_intensity` deliberately and separately:
// §89 is a readiness VETO on tissue, and a self-declaration must not unlock a veto (Willy,
// binding, same sitting). The seam is the veto, not the field.
//
// ⚠️ NOT a self-label, and NOT converted — both measured, both recorded:
//   · `meta.volume_profile` (7 rules). Composed from SIX triggers, of which §23's delivered ratio
//     is one; re-deriving it was measured and refused in the engine on 2026-11-03 (3,544 of 17,200
//     sampled plans pass §23 while being maintenance for another trigger, and would lose their
//     runner-facing `volume_constraint_note`). And deriving the exemption from the delivered ratio
//     would make `INV-PLAN-PEAK-OVER-BASE` unwakeable — the rule fires on exactly the condition
//     the derivation would read as "maintenance". A construction record, like the stored request.
//   · `meta.peak_km_target` (1 rule). §79's subject IS the target: "an upward declaration never
//     raises the peak TARGET above the assessed band". The delivered peak answers a different
//     question — one ADR-022 already governs, with its curve-vs-delivered divergence declared —
//     and it fires at 38.5 km against a 38 km band on a live plan. The two LEVELS in that rule
//     are C1's and do convert; the target does not.
//
/** The level the plan is built at on the intensity axis (§79). C1: the runner's, never the plan's label. */
const levelIntensity = (ctx: VerifyContext) => ctx.profile.levels.intensity.value
/** The level the plan is built at on the VOLUME axis: peak km, long-run caps, the fallback easy pace. */
const levelStructural = (ctx: VerifyContext) => ctx.profile.levels.structural.value
/** The race the runner asked for, from the request. `plan.meta.race_distance_km` is the stamp of it. */
const raceKm = (ctx: VerifyContext) => ctx.profile.race.distance_km
/** The runner's injury chips, lower-cased as the old checker's `metaInjuries` did. */
const injuriesOf = (ctx: VerifyContext) => (ctx.profile.injuries?.value ?? []).map(i => String(i).toLowerCase())

/**
 * RECAL-CHECKER-PAST-WEEKS-01 — the fitness week `n` was priced at. A time trial re-prices from its week on and keeps
 * the weeks before at the paces they were given (§125), recording them in `meta.prior_pricing`, so a pace rule judges a
 * week at its own VDOT, never the plan's latest. A null VDOT is a week priced from the level table.
 */
const pricedAt = (plan: Plan, n: number): { vdot: number | null; anchor: number | null } => {
  const e = (plan.meta.prior_pricing ?? []).find(p => n <= p.until_week)
  return e ? { vdot: e.vdot, anchor: e.vdot_training_anchor } : { vdot: plan.meta.vdot ?? null, anchor: plan.meta.vdot_training_anchor ?? null }
}
/** The fitness a plan's DISTANCES were sized at: a time trial never re-derives one (§125 Am. 3), so the first. */
const sizedAt = (plan: Plan): { vdot: number | null; anchor: number | null } => {
  const e = plan.meta.prior_pricing?.[0]
  return e ? { vdot: e.vdot, anchor: e.vdot_training_anchor } : { vdot: plan.meta.vdot ?? null, anchor: plan.meta.vdot_training_anchor ?? null }
}

/**
 * The easy pace (min/km) a time-anchored session is priced at for the DELIVERED volume reading.
 * The plan's own VDOT anchors first — construction records, the paces it was actually built at —
 * then the structural level's fallback. ONE owner, shared by the label-vs-delivered rule and the
 * three peak-volume rules, so the two cannot come to disagree about what the sessions add up to.
 * RECAL-CHECKER-PAST-WEEKS-01: "the paces it was built at" is the fitness its distances were SIZED at (`sizedAt`). A time
 * trial re-prices paces and never re-derives minutes or distance (§125 Am. 3, Am. 5), so the latest VDOT would re-read
 * the same sessions as a different volume.
 */
const pricingEasyPace = (plan: Plan, ctx: VerifyContext): number | null => {
  const { anchor, vdot } = sizedAt(plan)
  if (vdot != null && anchor != null) return paceGuide(anchor, vdot).easy
  return FALLBACK_EASY_MIN_PER_KM[levelStructural(ctx)] ?? null
}

/**
 * A week's DELIVERED volume: its placed running sessions, time-anchored ones priced at `easy`.
 * This is what C1 means by "the delivered sessions" — `w.weekly_km` is the plan's label for the
 * same quantity, and `INV-PLAN-WEEKLY-KM-MATCHES-SESSIONS` exists because the two can differ.
 *
 * ⚠️ `null` when nothing can price it: UNVERIFIED, never 0. `?? 0` asserts a session covered no
 * ground, which can only make a floor look satisfied (B5's ruling, and `SESSION-KM-01`'s class).
 *
 * 🔴 ROUNDED TO THE WHOLE KILOMETRE, AND THAT IS NOT COSMETIC — IT WAS MEASURED. A week states its
 * volume as an integer, and `INV-PLAN-WEEKLY-KM-MATCHES-SESSIONS` already decides whether the label
 * is honest at that grain (`Math.round(total)`, ±1 km). Reading the delivered sum at sub-kilometre
 * precision therefore re-decides every verdict that sits on a threshold WITHOUT a session changing:
 * measured on the live fleet 2026-11-25, one plan lost `INV-PLAN-PEAK-IN-PEAK-PHASE` because its
 * biggest week went from 38 to 37.5 km, moving the peak's share from 89.5% to 90.7% across §23's
 * 10% inversion line. That is `GOALPACE-5K-CLOCK-01`'s arithmetic — 4.66% to 5.44% across a 5% line
 * with no commit between — and it is not what C1 ruled. At this grain the two readings coincide
 * wherever the label agrees with the sessions and diverge exactly where it does not, which is the
 * divergence the sitting named and the only one it asked for.
 */
const deliveredKm = (w: Week, easy: number | null): number | null => {
  if (easy == null || !w.sessions) return null
  let total = 0
  for (const s of Object.values(w.sessions as Record<string, Session | undefined>)) {
    if (!s || s.type === 'strength' || s.type === 'rest' || s.type === 'race') continue
    if (s.distance_km == null && s.duration_mins == null) return null
    total += sessionKmOrZero(s, easy)
  }
  return Math.round(total)
}

/** `deliveredKm` across weeks, throwing (→ UNVERIFIED) rather than reading an unpriceable week as 0. */
const deliveredKmAll = (weeks: readonly Week[], easy: number | null): number[] =>
  weeks.map(w => {
    const km = deliveredKm(w, easy)
    if (km == null) throw new Error(`week ${w.n}'s delivered volume cannot be priced`)
    return km
  })

export const PREDICATES: Partial<Record<RuleId, Predicate>> = {
  // §64: every week but race week keeps at least one day off.
  'INV-PLAN-WEEK-HAS-REST-DAY': plan => plan.weeks.filter(governed).flatMap(w => {
    if (w.type === 'race') return []
    const all = daysOf(w).map(x => x.session)
    const hasRest = all.some(s => s?.type === 'rest') || all.filter(s => s && s.type !== 'rest').length < DAYS.length
    return hasRest ? [] : [{ rule_id: 'INV-PLAN-WEEK-HAS-REST-DAY', week: w.n, day: null, detail: 'no rest day' }]
  }),

  // §9: a placed session carries a distance or a duration.
  //
  // 🔴 ADR027-B3-STRICT-01 / sitting B2 — THE RACE-WEEK EXEMPTION IS A SIZE EXEMPTION, NOT A
  // LICENCE TO BE EMPTY, and the board ruled it a defect: "§9 has no race-week exemption."
  // `validatePlan` runs this inside its size loop, so it inherits `sizeExempt` and an EMPTY
  // race-week easy run or shakeout passes. The previous batch ported that faithfully and left a
  // note asking for a ruling rather than changing it; this is the ruling.
  //
  // ⚠️ SCOPED TO WHAT THE RULING NAMES. §9's floor legitimately does not govern a race-week easy
  // run (it may be short) or a shakeout (it is short by design) — but "shorter than the floor" and
  // "no distance and no duration at all" are different claims, and only the first was exempted.
  // The RACE itself stays exempt: the ruling does not name it, and a race row is sized from the
  // race distance rather than a training floor, so changing it is a separate question.
  'INV-PLAN-EMPTY-SESSION': plan => plan.weeks.filter(governed).flatMap(w =>
    running(w).filter(({ session: s }) => s.type !== 'race')
      .filter(({ session: s }) => (s.duration_mins ?? 0) === 0 && (s.distance_km ?? 0) === 0)
      .map(({ day }) => ({ rule_id: 'INV-PLAN-EMPTY-SESSION', week: w.n, day, detail: 'zero distance and zero duration' }))),

  // §9 (+ Am. on minutes): a distance-anchored session meets its type's floor, unless a quality session
  // holds the quality minutes or an easy weekday run fills its day's budget.
  'INV-PLAN-MIN-SESSION-SIZE': (plan, { input }) => {
    const f = floors(input.longest_recent_run_km)
    return plan.weeks.filter(governed).flatMap(w => {
      const placed = running(w)
      const all = daysOf(w).map(x => x.session)
      return placed.flatMap(({ day, session: s }) => {
        if (sizeExempt(w, s)) return []
        const long = isLongRun(s)
        const floor = long ? f.long
          : isSecondaryQuality(s, all) ? f.secondary_quality
          : s.type === 'quality' ? f.quality
          : f.easy
        const km = s.distance_km ?? 0
        if (!(km > 0 && km < floor)) return []
        const mins = s.duration_mins ?? 0
        const budget = WEEKDAYS.has(day)
          ? (input.day_budgets?.[day as 'mon'] ?? input.max_weekday_mins)
          : undefined
        const byMinutes = (s.type === 'quality' && mins >= GENERATION_CONFIG.QUALITY_FLOOR_MINS)
          || (s.type === 'easy' && !long && budget != null && mins >= Math.max(GENERATION_CONFIG.EASY_FLOOR_HELD_MINS, budget))
        return byMinutes ? [] : [{ rule_id: 'INV-PLAN-MIN-SESSION-SIZE', week: w.n, day, detail: `${km} km below a ${floor} km floor` }]
      })
    })
  },
}

/** A §82 floor hold the planner licensed: the session sits at (or under, within the held minutes) the easy floor. */
const licensedFloorHold = (s: Session, floorKm: number) =>
  s.floor_protected === true && (s.distance_km === floorKm
    || (s.distance_km != null && s.distance_km < floorKm && (s.duration_mins ?? Infinity) <= GENERATION_CONFIG.EASY_FLOOR_HELD_MINS))

const weekdayCap = (input: GeneratorInput, d: VerifierDay) =>
  WEEKDAYS.has(d) ? (input.day_budgets?.[d as 'mon'] ?? input.max_weekday_mins ?? null) : null

/** VERIFIER-DETAIL-CARRIES-VALUE-01: a magnitude finding states what it measured and the bound it broke, so the
 *  reshape fingerprint (which reads the detail) tells a long run at 55% of the week from one at 80%. Two decimals:
 *  enough to see a change, few enough that float noise is not one. */
const r2 = (n: number) => Math.round(n * 100) / 100
const vs = (phrase: string, actual: number, bound: number) => `${phrase}: ${r2(actual)} vs ${r2(bound)}`

/** A plan-local date: `YYYY-MM-DD` read as local midnight, as the plan's own dates are. */
const localDate = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d) }

const BATCH_2: Partial<Record<RuleId, Predicate>> = {
  // §9: outside race week, the long run is at least LONG_RUN_MIN_RATIO_VS_EASY × every easy run, in km…
  'INV-PLAN-LONG-IS-LONGEST': plan => plan.weeks.filter(governed).flatMap(w => {
    if (w.type === 'race') return []
    const placed = running(w), long = placed.find(x => isLongRun(x.session))
    if (long?.session.distance_km == null) return []
    const r = GENERATION_CONFIG.LONG_RUN_MIN_RATIO_VS_EASY
    return placed.filter(x => x.session.type === 'easy' && !isLongRun(x.session) && !isShakeout(x.session))
      .filter(x => x.session.distance_km != null && x.session.distance_km * r > long.session.distance_km! + 0.01)
      .map(x => ({ rule_id: 'INV-PLAN-LONG-IS-LONGEST', week: w.n, day: x.day, detail: vs('easy run inverts the long-vs-easy ratio (km)', x.session.distance_km! * r, long.session.distance_km!) }))
  }),

  // …and in minutes, for an easy run anchored by duration alone (§9 Am. 2), with half a minute of rounding.
  'INV-PLAN-LONG-IS-LONGEST-MINS': plan => plan.weeks.filter(governed).flatMap(w => {
    if (w.type === 'race') return []
    const placed = running(w), long = placed.find(x => isLongRun(x.session))
    if (long?.session.duration_mins == null) return []
    const r = GENERATION_CONFIG.LONG_RUN_MIN_RATIO_VS_EASY
    return placed.filter(x => x.session.type === 'easy' && !isLongRun(x.session) && !isShakeout(x.session))
      .filter(x => x.session.distance_km == null && x.session.duration_mins != null
        && x.session.duration_mins * r > long.session.duration_mins! + 0.5 * r + 0.5)
      .map(x => ({ rule_id: 'INV-PLAN-LONG-IS-LONGEST-MINS', week: w.n, day: x.day, detail: vs('easy run inverts the long-vs-easy ratio (minutes)', x.session.duration_mins! * r, long.session.duration_mins!) }))
  }),

  // §18: nothing but rest or the race on a day the runner cannot train.
  'INV-PLAN-NO-SESSIONS-ON-BLOCKED-DAYS': (plan, { input }) => {
    const blocked = normaliseDays(input.days_cannot_train)
    return plan.weeks.filter(governed).flatMap(w => daysOf(w)
      .filter(x => x.session && x.session.type !== 'rest' && x.session.type !== 'race' && blocked.has(x.day))
      .map(x => ({ rule_id: 'INV-PLAN-NO-SESSIONS-ON-BLOCKED-DAYS', week: w.n, day: x.day, detail: `session on blocked ${x.day}` })))
  },

  // §81: an unstructured weekday run fits the time the runner gave that day, unless held at the easy floor.
  'INV-PLAN-MAX-WEEKDAY-MINS': (plan, { input }) => {
    if (input.max_weekday_mins == null && input.day_budgets == null) return []
    const floor = floors(input.longest_recent_run_km).easy
    return plan.weeks.filter(governed).flatMap(w => daysOf(w).flatMap(({ day, session: s }) => {
      const cap = weekdayCap(input, day)
      if (cap == null || !s?.duration_mins || isLongRun(s) || isStructuredSession(s) || licensedFloorHold(s, floor)) return []
      return s.duration_mins > cap ? [{ rule_id: 'INV-PLAN-MAX-WEEKDAY-MINS', week: w.n, day, detail: `${s.duration_mins} min over a ${cap} min day` }] : []
    }))
  },

  // §122: a foundation weekday run carries a duration whenever the plan's easy pace can give it one…
  'INV-PLAN-FOUNDATION-WEEKDAY-HAS-DURATION': plan => {
    if (easyMinPerKm(plan) == null) return []
    return plan.weeks.filter(w => w.n <= 0).flatMap(w => daysOf(w)
      .filter(x => WEEKDAYS.has(x.day) && x.session && x.session.type !== 'rest'
        && x.session.distance_km != null && x.session.duration_mins == null)
      .map(x => ({ rule_id: 'INV-PLAN-FOUNDATION-WEEKDAY-HAS-DURATION', week: w.n, day: x.day, detail: 'distance with no duration' })))
  },

  // …and fits the day's budget, unless it is the long run, structured, or held at the floor.
  'INV-PLAN-FOUNDATION-WEEKDAY-WITHIN-BUDGET': (plan, { input }) => {
    const paced = easyMinPerKm(plan) != null
    const floor = floors(input.longest_recent_run_km).easy
    return plan.weeks.filter(w => w.n <= 0).flatMap(w => daysOf(w).flatMap(({ day, session: s }) => {
      if (!WEEKDAYS.has(day) || !s || s.type === 'rest') return []
      if (paced && s.distance_km != null && s.duration_mins == null) return []   // HAS-DURATION's finding
      const cap = weekdayCap(input, day)
      if (cap == null || s.duration_mins == null || isLongRun(s) || isStructuredSession(s) || licensedFloorHold(s, floor)) return []
      return s.duration_mins > cap ? [{ rule_id: 'INV-PLAN-FOUNDATION-WEEKDAY-WITHIN-BUDGET', week: w.n, day, detail: `${s.duration_mins} min over a ${cap} min day` }] : []
    }))
  },

  // §12: every easy-family run (anything not rest, strength, cross-train, quality, hard or the race) has a pace.
  'INV-PLAN-EASY-PACE-PRESENT': plan => plan.weeks.flatMap(w => daysOf(w)
    .filter(({ session: s }) => !!s && !['rest', 'strength', 'cross-train', 'hard', 'race'].includes(s.type)
      && !isQualitySession(s) && !(typeof s.pace_target === 'string' && s.pace_target.trim().length > 0))
    .map(x => ({ rule_id: 'INV-PLAN-EASY-PACE-PRESENT', week: w.n, day: x.day, detail: 'no pace target' }))),

  // §77: the race sits on the race date's weekday, and nothing is scheduled after it.
  'INV-PLAN-RACE-ON-RACE-DAY': plan => {
    const iso = plan.meta.race_date
    const main = plan.weeks.filter(w => w.n > 0)
    const last = main[main.length - 1]
    if (!iso || !last?.date) return []
    // NOT gated on the race date falling in the final week (code review): validatePlan raises COVERS-RACE-DATE
    // for that AND still checks the weekday here, so both findings stand together.
    const race = localDate(iso)
    const placed = daysOf(last).find(x => x.session?.type === 'race')
    if (!placed) return []
    const raceDay = DAYS[(race.getDay() + 6) % 7]
    const out: Raw[] = []
    if (placed.day !== raceDay) out.push({ rule_id: 'INV-PLAN-RACE-ON-RACE-DAY', week: last.n, day: placed.day, detail: `race on ${placed.day}, race date is a ${raceDay}` })
    for (const x of daysOf(last)) {
      if (!x.session || x.session.type === 'race' || x.session.type === 'rest') continue
      if (DAYS.indexOf(x.day) > DAYS.indexOf(raceDay)) out.push({ rule_id: 'INV-PLAN-RACE-ON-RACE-DAY', week: last.n, day: x.day, detail: 'scheduled after the race' })
    }
    return out
  },

  // §80: a duration-anchored session keeps its minutes and stays duration-primary.
  'INV-PLAN-DURATION-ANCHORED-KEEPS-MINUTES': plan => plan.weeks.filter(governed).flatMap(w => running(w)
    .filter(({ session: s }) => s.duration_anchored
      && (!(typeof s.duration_mins === 'number' && s.duration_mins > 0) || s.primary_metric !== 'duration'))
    .map(x => ({ rule_id: 'INV-PLAN-DURATION-ANCHORED-KEEPS-MINUTES', week: w.n, day: x.day, detail: 'lost its minutes or its duration metric' }))),
}
Object.assign(PREDICATES, BATCH_2)

/** Plan-level findings carry week 0, as `validatePlan` does (no live week has n = 0). */
const PLAN = 0

const BATCH_3: Partial<Record<RuleId, Predicate>> = {
  // §18: the stated longest run cannot exceed the stated week.
  'INV-INPUT-LONGEST-LE-WEEKLY': (_plan, { input }) => {
    const weekly = input.current_weekly_km ?? 0, longest = input.longest_recent_run_km ?? 0
    return weekly > 0 && longest > weekly
      ? [{ rule_id: 'INV-INPUT-LONGEST-LE-WEEKLY', week: PLAN, day: null, detail: vs('longest run above the weekly total', longest, weekly) }] : []
  },

  // §76: the final main week contains the race date.
  'INV-PLAN-COVERS-RACE-DATE': plan => {
    const iso = plan.meta.race_date
    const main = plan.weeks.filter(w => w.n > 0)
    const last = main[main.length - 1]
    if (!iso || !last?.date) return []
    const start = localDate(last.date), race = localDate(iso)
    const end = new Date(start); end.setDate(end.getDate() + 6)
    return race < start || race > end
      ? [{ rule_id: 'INV-PLAN-COVERS-RACE-DATE', week: last.n, day: null, detail: 'final week does not contain the race date' }] : []
  },

  // §36: consecutive taper weeks (race week aside) do not repeat the same quality session at the same pace.
  'INV-PLAN-TAPER-VARIETY': plan => {
    const out: Raw[] = []
    let prev: { label: string; pace: string } | null = null
    for (const w of plan.weeks.filter(x => x.phase === 'taper' && x.type !== 'race')) {
      const q = Object.values(w.sessions as Record<string, Session | undefined>).find(x => x?.type === 'quality')
      if (!q) { prev = null; continue }
      const label = q.catalogue_id ?? q.label ?? '', pace = q.pace_target ?? ''
      if (prev && prev.label === label && prev.pace === pace) out.push({ rule_id: 'INV-PLAN-TAPER-VARIETY', week: w.n, day: null, detail: 'repeats the previous taper quality' })
      prev = { label, pace }
    }
    return out
  },

  // §49: the taper (race week included) is no longer than its distance allows.
  'INV-PLAN-TAPER-DURATION-CAP': (plan, { input }) => {
    const cap = GENERATION_CONFIG.MAX_TAPER_PHASE_WEEKS[raceDistanceKey(input.race_distance_km) as keyof typeof GENERATION_CONFIG.MAX_TAPER_PHASE_WEEKS]
    const n = plan.weeks.filter(w => w.phase === 'taper').length
    return n > cap ? [{ rule_id: 'INV-PLAN-TAPER-DURATION-CAP', week: PLAN, day: null, detail: `${n} taper weeks over a cap of ${cap}` }] : []
  },

  // §49 Amendment 1: the cap's OTHER END. The table is a band, so the plan must also deliver its
  // stated number of actual taper weeks BEFORE the race.
  // ⚠️ COUNTED DIFFERENTLY FROM THE RULE ABOVE, deliberately: the cap counts taper-phase weeks
  // INCLUDING race week, and reusing that count would pass a plan whose taper phase IS race week
  // alone — which is exactly the 6-week 5K the amendment was ruled for.
  // ⚠️ Derived from L2's catalogue, not from the plan's own phase labels, for the usual reason: a
  // plan that mislabels its phases must not be able to talk its way out of the rule.
  'INV-PLAN-TAPER-WEEKS-FLOOR': (plan, { input }) => {
    // Scoped to a plan that builds to a race: a maintenance or base-build block has no taper by
    // design, and a floor would fire on every one of them.
    const buildsToARace = plan.weeks.some(w => w.phase === 'taper' || w.type === 'race')
    if (!buildsToARace) return []
    const key = raceDistanceKey(input.race_distance_km) as keyof typeof GENERATION_CONFIG.TAPER_QUALITY_PER_WEEK
    const authored = GENERATION_CONFIG.TAPER_QUALITY_PER_WEEK[key].length - 1
    const live = plan.weeks.filter(w => w.n > 0)
    const lastWeekN = live.length ? Math.max(...live.map(w => w.n)) : 0
    const beforeRace = live.filter(w => w.phase === 'taper' && w.n < lastWeekN).length
    return beforeRace < authored
      ? [{ rule_id: 'INV-PLAN-TAPER-WEEKS-FLOOR', week: PLAN, day: null,
           detail: `${beforeRace} taper weeks before the race, floor is ${authored}` }]
      : []
  },

  // §39 Am. 1: in the protected days before a race, nothing longer than the shakeout cap.
  //
  // 🔴 ADR027-B3-STRICT-01 / sitting B1, SECOND HALF — A DISTANCE-ONLY SESSION WAS PRICED AT ZERO
  // MINUTES. The cap is in minutes and both arms read `duration_mins ?? 0`, so a session anchored
  // on distance alone could never exceed it: `?? 0` asserts the session took no time, which is the
  // `SESSION-KM-01` class ("`?? 0` is not a safe default: it asserts this session covered no
  // ground"). The board: *"price a distance-only session at the runner's easy pace."*
  //
  // ⚠️ THE COMPARISON STAYS IN MINUTES, because that is what the PRODUCER caps on. `ruleEngine`'s
  // `enforceCap` tests `s.duration_mins > capMins`, so converting the cap to km here would make
  // the checker measure a different quantity from the rule it guards — the recorded
  // "checker reads a different source from the producer" class. Instead the SESSION is priced into
  // minutes: distance x the plan's easy pace.
  //
  // 📐 LATENT, AND MEASURED BEFORE BUILDING: across 64 generated plans, **0 of 280 sessions** in
  // the protected window are distance-only — every one carries `duration_mins`. ⚠️ The producer's
  // own `enforceCap` has the identical `!= null` guard, so the hole is latent on both sides; that
  // is why fixing the checker alone cannot produce a loud flag with nothing behind it.
  'INV-PLAN-NO-RACE-EVE-SESSION': plan => {
   const easy = easyMinPerKm(plan)
   // Minutes if stated; else the distance at the plan's easy pace; else `null` — unverified,
   // never zero, so an unpriceable session is not silently declared short.
   const minsOf = (s: Session): number | null => {
     if (s.duration_mins != null && Number.isFinite(s.duration_mins)) return s.duration_mins
     if (s.distance_km != null && Number.isFinite(s.distance_km) && easy != null) return s.distance_km * easy
     return null
   }
   const over = (s: Session): boolean => {
     const m = minsOf(s)
     return m != null && m > GENERATION_CONFIG.RACE_WEEK_SHAKEOUT_MAX_MINS
   }
   return (plan.weeks.flatMap((w): Raw[] => {
    const entries = daysOf(w)
    const race = entries.find(x => x.session?.type === 'race')
    const raceIdx = race ? DAYS.indexOf(race.day) : -1
    if (raceIdx < 0) return []
    return entries.filter(({ day, session: s }) => {
      if (!s || s.type === 'rest' || s.type === 'race') return false
      const idx = DAYS.indexOf(day)
      if (idx < 0 || idx >= raceIdx || raceIdx - idx > GENERATION_CONFIG.RACE_EVE_PROTECTED_DAYS) return false
      return over(s)
    }).map(x => ({ rule_id: 'INV-PLAN-NO-RACE-EVE-SESSION', week: w.n, day: x.day, detail: vs('over the shakeout cap before the race', minsOf(x.session!) ?? 0, GENERATION_CONFIG.RACE_WEEK_SHAKEOUT_MAX_MINS) }))
  }) as Raw[]).concat(plan.weeks.flatMap((w, k) => {
    // Across the week boundary (MONDAY-RACE-EVE-LONG-RUN-01): a race early in the week has race eve in the previous week.
    const race = daysOf(w).find(x => x.session?.type === 'race')
    const raceIdx = race ? DAYS.indexOf(race.day) : -1
    const prev = k > 0 ? plan.weeks[k - 1] : undefined
    if (raceIdx < 0 || !prev) return []
    const out: Raw[] = []
    for (let before = raceIdx + 1; before <= GENERATION_CONFIG.RACE_EVE_PROTECTED_DAYS; before++) {
      const day = DAYS[7 + raceIdx - before], s = prev.sessions?.[day]
      if (s && s.type !== 'rest' && s.type !== 'race' && over(s))
        out.push({ rule_id: 'INV-PLAN-NO-RACE-EVE-SESSION', week: prev.n, day, detail: vs('over the shakeout cap the day before a race early in the week', minsOf(s) ?? 0, GENERATION_CONFIG.RACE_WEEK_SHAKEOUT_MAX_MINS) })
    }
    return out
  }))
  },

  // §39 Am. 2 (RACE-WEEK-EASY-PLACE-01): in race week, a run that is neither a shakeout nor the race
  // comes BEFORE every shakeout, and only a time-targeted plan carries one at all.
  //
  // ⚠️ Reads `role === 'shakeout'` and day order, never a label: the enricher rewrites labels
  // (D-17), and "Race-week easy" is exactly the kind of string it would. Scoped to the plan's RACE
  // week (`type === 'race'`), so a tune-up callout elsewhere is not read as a race week.
  'INV-PLAN-RACE-WEEK-EASY-ORDER': (plan, { input }) => plan.weeks.flatMap((w): Raw[] => {
    if (w.type !== 'race') return []
    const entries = daysOf(w)
    const race = entries.find(x => x.session?.type === 'race')
    const raceIdx = race ? DAYS.indexOf(race.day) : -1
    if (raceIdx < 0) return []
    const runs = entries.filter(x => {
      const s = x.session
      return s != null && s.type !== 'rest' && s.type !== 'race' && s.type !== 'strength'
        && s.type !== 'cross-train' && DAYS.indexOf(x.day) >= 0 && DAYS.indexOf(x.day) < raceIdx
    })
    const shakeoutIdx = runs.filter(x => x.session!.role === 'shakeout').map(x => DAYS.indexOf(x.day))
    const firstShakeout = shakeoutIdx.length ? Math.min(...shakeoutIdx) : Infinity
    return runs.filter(x => x.session!.role !== 'shakeout').flatMap((x): Raw[] => {
      if (input.goal !== 'time_target')
        return [{ rule_id: 'INV-PLAN-RACE-WEEK-EASY-ORDER', week: w.n, day: x.day,
          detail: 'a race-week run beyond the shakeouts on a plan that is not time-targeted (§39 scope)' }]
      // Length before order: an earlier day whose own weekday budget is tighter would cut the run to shakeout size,
      // so the run may stay after a shakeout on that day (§39 Am. 2, the same sitting's ruling on length).
      const room = (d: VerifierDay) => weekdayCap(input, d) ?? Infinity
      if (DAYS.indexOf(x.day) > firstShakeout && room(DAYS[firstShakeout]) >= room(x.day))
        return [{ rule_id: 'INV-PLAN-RACE-WEEK-EASY-ORDER', week: w.n, day: x.day,
          detail: 'the race-week easy run falls after a shakeout (§39 Am. 2)' }]
      return []
    })
  }),

  // §4: main-week phases each form one block, in the order base, build, peak, taper.
  'INV-PLAN-PHASE-STRUCTURE': plan => {
    const blocks: string[] = []
    for (const w of plan.weeks) {
      if (w.n < 1) continue
      const ph = w.phase ?? 'base'
      if (blocks[blocks.length - 1] !== ph) blocks.push(ph)
    }
    const out: Raw[] = []
    if (blocks.some((ph, i) => blocks.indexOf(ph) !== i)) out.push({ rule_id: 'INV-PLAN-PHASE-STRUCTURE', week: PLAN, day: null, detail: `phase returns: ${blocks.join(' > ')}` })
    const order = ['base', 'build', 'peak', 'taper']
    const ranks = blocks.map(ph => order.indexOf(ph)).filter(r => r >= 0)
    if (!ranks.every((r, i) => i === 0 || r > ranks[i - 1])) out.push({ rule_id: 'INV-PLAN-PHASE-STRUCTURE', week: PLAN, day: null, detail: `phases out of order: ${blocks.join(' > ')}` })
    return out
  },

  // §87 (with the recovery cadence): no deload opens a base or build phase, and placement never yields fewer
  // deloads than the cadence calls for. The masters cadence applies when age is absent.
  'INV-PLAN-DELOAD-PLACEMENT': (plan, { input }) => {
    const masters = typeof input.age !== 'number' || !Number.isFinite(input.age) || input.age >= GENERATION_CONFIG.MASTERS_AGE_THRESHOLD
    const every = masters ? GENERATION_CONFIG.RECOVERY_WEEK_FREQUENCY_MASTERS : GENERATION_CONFIG.RECOVERY_WEEK_FREQUENCY_STANDARD
    const phase = new Map<number, string>()
    for (const w of plan.weeks) if (w.phase) phase.set(w.n, w.phase)
    const inScope = (n: number) => n >= 1 && (phase.get(n) === 'base' || phase.get(n) === 'build')
    const due = plan.weeks.filter(w => inScope(w.n) && w.n % every === 0).length
    const deloads = plan.weeks.filter(w => w.type === 'deload')
    const out: Raw[] = deloads
      .filter(w => w.n > 1 && inScope(w.n) && phase.get(w.n - 1) != null && phase.get(w.n) !== phase.get(w.n - 1))
      .map(w => ({ rule_id: 'INV-PLAN-DELOAD-PLACEMENT', week: w.n, day: null, detail: 'deload opens a phase' }))
    if (deloads.length < due) out.push({ rule_id: 'INV-PLAN-DELOAD-PLACEMENT', week: PLAN, day: null, detail: `cadence: ${deloads.length} deloads, ${due} due` })
    return out
  },
}
Object.assign(PREDICATES, BATCH_3)

const BATCH_4: Partial<Record<RuleId, Predicate>> = {
  // §8: quality sessions per week stay under the ceiling for the runner's INTENSITY level. A
  // beginner with a time goal has its own small ceiling. Level AND goal come from the profile: the goal as
  // the engine normalises it (a time target with no time is a finish goal), never the plan's own meta.
  'INV-PLAN-QUALITY-PER-WEEK': (plan, { profile }) => {
    const level = profile.levels.intensity.value
    const max = level === 'beginner' && profile.race.goal === 'time_target'
      ? GENERATION_CONFIG.BEGINNER_TIME_TARGET_QUALITY_PER_WEEK_MAX
      : GENERATION_CONFIG.QUALITY_SESSIONS_PER_WEEK_MAX[level]
    // Unverified is never a pass: an unknown level has no ceiling to compare against.
    if (typeof max !== 'number') throw new Error(`QUALITY-PER-WEEK: no ceiling for level ${String(level)}`)
    return plan.weeks.filter(governed).flatMap(w => {
      const n = running(w).filter(x => x.session.type === 'quality').length
      return n > max ? [{ rule_id: 'INV-PLAN-QUALITY-PER-WEEK', week: w.n, day: null, detail: `${n} quality sessions over a ceiling of ${max}` }] : []
    })
  },

  // §9/§10/§113: in weeks 1 and 2 the long run stays within a multiple of the runner's longest recent run
  // (never below the long-run floor).
  'INV-PLAN-WEEK-1-2-LONG-CAP': (plan, { input }) => {
    const longest = input.longest_recent_run_km
    if (typeof longest !== 'number') return []
    const cap = Math.max(longest * GENERATION_CONFIG.WEEK_1_2_LONG_RUN_CAP_MULTIPLIER, floors(longest).long)
    return plan.weeks.filter(w => governed(w) && w.n > 0 && w.n <= 2).flatMap(w => {
      const long = running(w).find(x => isLongRun(x.session))
      return long && long.session.distance_km != null && long.session.distance_km > cap + 0.01
        ? [{ rule_id: 'INV-PLAN-WEEK-1-2-LONG-CAP', week: w.n, day: long.day, detail: vs('long run over the week 1-2 cap', long.session.distance_km, cap) }] : []
    })
  },

  // §23: peak volume is at least PEAK_OVER_BASE_RATIO of week 1's, unless the plan is a maintenance profile.
  // Only on a plan of PEAK_OVERLOAD_MIN_PLAN_WEEKS main weeks or more (code review: the first port missed it).
  // 🔴 C1: BOTH ENDS OF THE RATIO ARE THE DELIVERED SESSIONS, not the weeks' `weekly_km` labels.
  // ⚠️ `volume_profile` stays: a construction record, for the measured reason at `levelIntensity`.
  'INV-PLAN-PEAK-OVER-BASE': (plan, ctx) => {
    const total = plan.weeks.filter(w => w.n > 0).length || plan.weeks.length
    if (total < GENERATION_CONFIG.PEAK_OVERLOAD_MIN_PLAN_WEEKS) return []
    const first = plan.weeks.find(w => w.phase !== 'foundation') ?? plan.weeks[0]
    const peaks = plan.weeks.filter(w => w.phase === 'peak')
    if (!first || !peaks.length || plan.meta.volume_profile === 'maintenance') return []
    const easy = pricingEasyPace(plan, ctx)
    const w1 = deliveredKmAll([first], easy)[0]
    if (!(w1 > 0)) return []
    const ratio = Math.max(...deliveredKmAll(peaks, easy)) / w1
    return ratio < GENERATION_CONFIG.PEAK_OVER_BASE_RATIO
      ? [{ rule_id: 'INV-PLAN-PEAK-OVER-BASE', week: PLAN, day: null, detail: `peak at ${Math.round(ratio * 100)}% of week 1: ${r2(ratio * w1)} of ${r2(w1)} km` }] : []
  },

  // §8/§9: a second quality session needs MIN_TRAINING_DAYS_FOR_SECOND_QUALITY training days.
  'INV-PLAN-SECOND-QUALITY-MIN-DAYS': (plan, { input }) => {
    const days = Math.min(input.days_available ?? 7, GENERATION_CONFIG.MAX_TRAINING_DAYS_PER_WEEK)
    if (days >= GENERATION_CONFIG.MIN_TRAINING_DAYS_FOR_SECOND_QUALITY) return []
    return plan.weeks.flatMap(w => {
      const n = daysOf(w).filter(x => x.session?.type === 'quality').length
      return n > 1 ? [{ rule_id: 'INV-PLAN-SECOND-QUALITY-MIN-DAYS', week: w.n, day: null, detail: `${n} quality sessions on a ${days}-day week` }] : []
    })
  },
}
Object.assign(PREDICATES, BATCH_4)

/** §45 Am. 4, §116 Am. 17: a plan resumes from a cut week's planned size only while the run of cut weeks it is in is short enough. */
const resumesAt = (i: number, cut: (i: number) => boolean): boolean => {
  if (!cut(i)) return false
  let lo = i, hi = i
  while (cut(lo - 1)) lo--
  while (cut(hi + 1)) hi++
  return hi - lo + 1 <= GENERATION_CONFIG.SOFTENED_LONG_RUN_MAX_RESUMED_WEEKS
}

const BATCH_5: Partial<Record<RuleId, Predicate>> = {
  // §45 (+ Am. 2): the long run grows at most LONG_RUN_PROGRESSION_CAP_PCT, or an absolute step that tapers with
  // the run's length, plus one rounding step. After a step-back or deload week the bar is the week BEFORE it,
  // within a tolerance. Not across the foundation-to-main boundary, and not into race week.
  'INV-PLAN-LR-PROGRESSION-CAP': plan => {
    const pct = GENERATION_CONFIG.LONG_RUN_PROGRESSION_CAP_PCT / 100
    const tol = 1 + GENERATION_CONFIG.LONG_RUN_DELOAD_STEP_BACK_TOLERANCE_PCT / 100
    const lr = (w: Week): number | null => {
      const s = Object.values((w.sessions ?? {}) as Record<string, Session | undefined>).find(x => !!x && isLongRun(x))
      return s ? sessionKmSelfPaced(s) ?? null : null
    }
    // Am. 4: a long run softened for a worn-out runner, or after a load spike, is read at its planned size, unless the weeks beside it were too.
    const share = (i: number) => Object.values((plan.weeks[i]?.sessions ?? {}) as Record<string, Session | undefined>)
      .find(x => !!x && isLongRun(x))?.softened_to
    const from = (i: number): number | null => {
      const km = lr(plan.weeks[i]), s = share(i)
      if (km == null || s == null) return km
      return resumesAt(i, x => share(x) != null) ? km / s : km
    }
    const out: Raw[] = []
    for (let i = 1; i < plan.weeks.length; i++) {
      const prev = plan.weeks[i - 1], curr = plan.weeks[i]
      if (curr.type === 'race' || (prev.phase === 'foundation' && curr.phase !== 'foundation')) continue
      const a = from(i - 1), b = lr(curr)
      if (a == null || b == null) continue
      const before = i >= 2 ? from(i - 2) : null
      const stepBack = prev.type === 'deload' || (before != null && prev.type !== 'race' && a < before - 0.01)
      if (stepBack && before != null && b <= before * tol + 0.01) continue
      const abs = Math.min(GENERATION_CONFIG.LONG_RUN_PROGRESSION_CAP_ABS_KM, a * GENERATION_CONFIG.LONG_RUN_ABS_STEP_MAX_PCT_OF_LR / 100)
      const allowed = Math.max(a * pct, abs) + GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM
      if (b - a <= allowed + 0.01) continue
      // Name the arm that BOUND (DUNCAN-RESIDUAL-LOAD-01): a small miss over the step-back allowance once read
      // as a +59% spike because the raw week-on-week jump was reported instead.
      const detail = stepBack && before != null
        ? `long run ${r2(b)} km over the step-back allowance of ${(before * tol).toFixed(2)} km by ${(b - before * tol).toFixed(2)} km`
        : `long run +${(b - a).toFixed(1)} km over an allowed +${allowed.toFixed(1)} km, ${r2(a)} to ${r2(b)} km`
      out.push({ rule_id: 'INV-PLAN-LR-PROGRESSION-CAP', week: curr.n, day: null, detail })
    }
    return out
  },

  // §45 (FOUNDER-PLAN-REVIEW-02, 2026-12-19): the long run after a deload RETURNS to where it was before the deload.
  // The cap above only stops a long run growing too fast; nothing caught one held below the distance the runner had
  // already covered, and every deload in the founder's plan cost the long run 3–8 km (23 → 15.5 → 20.5, the plan asked
  // for 28.5). Base and build loading weeks only: peak alternates by design and taper falls. A week stamped as a peak
  // step-back is exempt. A warning: the engine's own volume curve may place a shorter run there, and the
  // residual is a coaching question rather than a broken plan.
  'INV-PLAN-LR-DELOAD-REBOUND': plan => {
    const lr = (w: Week): number | null => {
      const s = Object.values((w.sessions ?? {}) as Record<string, Session | undefined>).find(x => !!x && isLongRun(x))
      return s ? sessionKmSelfPaced(s) ?? null : null
    }
    const deload = (w: Week) => w.type === 'deload' || w.badge === 'deload'
    const out: Raw[] = []
    const ws = plan.weeks.filter(w => w.n >= 1)
    for (let i = 2; i < ws.length; i++) {
      const pre = ws[i - 2], d = ws[i - 1], w = ws[i]
      if (!deload(d) || deload(pre) || deload(w) || w.type === 'race' || w.peak_stepback === true) continue
      if (w.phase !== 'base' && w.phase !== 'build') continue
      if (w.n !== d.n + 1 || d.n !== pre.n + 1) continue
      const before = lr(pre), after = lr(w)
      if (before == null || after == null) continue
      if (after + GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM + 1e-9 < before)
        out.push({ rule_id: 'INV-PLAN-LR-DELOAD-REBOUND', week: w.n, day: null,
          detail: `long run back at ${r2(after)} km after the deload, under the ${r2(before)} km before it` })
    }
    return out
  },

  // §45 Am. 5 (LR-STEP-SIZE-01): a long run well past the longest of the last four weeks, which is where a step is new
  // load. A disclosure, not a defect: the engine keeps such a step when its search finds no climb to the same longest run
  // without making something else worse. Re-derived here from the delivered sessions, never from the builder's arithmetic.
  'INV-PLAN-LR-NEW-TERRITORY': (plan, { input }) => {
    const out: Raw[] = []
    const seen: number[] = []
    for (const w of plan.weeks.filter(x => x.n >= 1)) {
      const s = Object.values((w.sessions ?? {}) as Record<string, Session | undefined>).find(x => !!x && isLongRun(x))
      const km = s ? sessionKmSelfPaced(s) ?? 0 : 0
      const window = seen.slice(-GENERATION_CONFIG.LONG_RUN_CLIMB_WINDOW_WEEKS)
      if (window.length < GENERATION_CONFIG.LONG_RUN_CLIMB_WINDOW_WEEKS) window.push(input.longest_recent_run_km ?? 0)
      seen.push(km)
      const light = w.type === 'deload' || w.badge === 'deload' || w.peak_stepback === true
      if (light || w.type === 'race' || w.phase === 'taper' || km <= 0) continue
      const recent = Math.max(...window)
      if (recent <= 0 || km - recent <= GENERATION_CONFIG.LONG_RUN_CLIMB_FREE_STEP_KM + 1e-9) continue
      if (km <= recent * (1 + GENERATION_CONFIG.LONG_RUN_CLIMB_TRIGGER_PCT / 100) + 1e-9) continue
      out.push({ rule_id: 'INV-PLAN-LR-NEW-TERRITORY', week: w.n, day: null,
        detail: `long run ${r2(km)} km, ${Math.round((km / recent - 1) * 100)}% past the ${r2(recent)} km that was the longest in four weeks` })
    }
    return out
  },

  // §46: a time-targeted marathon or ultra peaks at or above its distance's floor (not on a maintenance profile).
  // 🔴 C1: THE PEAK IS THE PLACED SESSIONS, NOT THE WEEK'S LABEL. This is the rule the sitting named —
  // a peak whose stated km meets the floor while its sessions do not was passing, and a FLOOR is a
  // claim about what the runner actually runs. ⚠️ `volume_profile` stays (see `levelIntensity`).
  'INV-PLAN-PEAK-VOLUME-FLOOR-LONG-RACES': (plan, ctx) => {
    const { input, profile } = ctx
    if (profile.race.goal !== 'time_target' || plan.meta.volume_profile === 'maintenance') return []
    const d = input.race_distance_km
    const floor = d >= 40 && d <= 43 ? d * GENERATION_CONFIG.MARATHON_PEAK_VOLUME_FLOOR_RATIO
      : d > 43 && d <= 55 ? d * GENERATION_CONFIG.ULTRA_50K_PEAK_VOLUME_FLOOR_RATIO
      : d > 55 ? Math.min(d * GENERATION_CONFIG.ULTRA_LONG_PEAK_VOLUME_FLOOR_RATIO, GENERATION_CONFIG.ULTRA_PEAK_VOLUME_FLOOR_CAP_KM)
      : 0
    if (!(floor > 0)) return []
    const peaks = plan.weeks.filter(w => w.phase === 'peak')
    // A peak week whose sessions cannot be priced cannot be checked; `deliveredKmAll` throws, which makes
    // verifyPlan report the rule UNVERIFIED (validatePlan lets the NaN pass silently, so the two differ
    // on such a plan by design — and silence on a FLOOR reads as "satisfied", the worst outcome).
    const peak = peaks.length ? Math.max(...deliveredKmAll(peaks, pricingEasyPace(plan, ctx))) : 0
    return peak + 0.01 < floor ? [{ rule_id: 'INV-PLAN-PEAK-VOLUME-FLOOR-LONG-RACES', week: PLAN, day: null, detail: `peak ${peak} km delivered under ${Math.round(floor)} km` }] : []
  },

  // §53: across the plan (race week aside) no one quality row repeats more than its share allows; the
  // allowance rises when the catalogue pools are too small to avoid it (the pigeonhole bound).
  'INV-PLAN-QUALITY-VARIETY-FULL-PLAN': plan => {
    const counts = new Map<string, number>()
    let total = 0
    for (const w of plan.weeks) {
      if (w.type === 'race') continue
      for (const s of Object.values((w.sessions ?? {}) as Record<string, Session | undefined>)) {
        if (!s || s.type !== 'quality') continue
        const k = (s.catalogue_id ?? s.label ?? '').trim()
        if (!k) continue
        counts.set(k, (counts.get(k) ?? 0) + 1); total++
      }
    }
    if (!total) return []
    const share = Math.floor(total / GENERATION_CONFIG.QUALITY_VARIETY_DENOMINATOR) + GENERATION_CONFIG.QUALITY_VARIETY_ALLOWANCE
    // ✅ ADR027-B3-STRICT-01 / sitting B10 — *"The bound uses the same weeks it counts."* IT ALREADY
    // DOES, and the premise the board ruled on was measured FALSE: a race week never holds a
    // `type: 'quality'` session, so no pool entry ever comes from one. **0 race-week quality
    // sessions across 2,396 cohort plans (stride-sampled from 41,472), 37 corpus plans and 44 live
    // plans.** There was nothing to align BY WEEK, which is also why the board marked the row
    // latent. Held mechanical by `lib/plan/qualityPoolAlignment.test.ts`, so if the engine ever
    // puts quality in a race week the premise becomes live and a gate says so.
    //
    // 🔴 WHAT IS REALLY MISALIGNED IS PER-PICK, NOT PER-WEEK, AND IT IS FILED RATHER THAN FIXED
    // HERE (`QUALITY-POOL-PICK-ALIGNMENT-01`). The producer pushes one pool size per PICK, and the
    // live fleet carries **196 entries against 216 non-race quality sessions, 4 of 44 plans
    // disagreeing** — three legacy plans predating the field, and one with **8 entries for 9
    // picks**. Short lowers the pigeonhole bound and can fire falsely; long raises it and can
    // silence a real finding (reachable: two regen scripts copy `quality_pool_sizes` between plans).
    //
    // ⚠️ I TRIED TO MAKE THE VERIFIER DECLINE ON A MISMATCH AND REVERTED IT ON REVIEW. Returning
    // early abandoned the `share` bound too, which needs no pool data at all — so a plan with six
    // identical rows and a short list went from a real §53 finding to a bare `unverified`. **And
    // the two guards that should have caught the swap are both blind to it**: the agreement
    // harness keys findings on `rule|week|day|severity` with the detail excluded, and the shadow's
    // `lost` joins on rule id with no `isUnverified` filter, so a real finding REPLACED by an
    // unverified one counts as neither lost nor gained. Those are the bigger finds and they are
    // filed: `VERIFIER-UNVERIFIED-KEY-COLLISION-01`.
    const pools = plan.meta.quality_pool_sizes ?? []
    let pigeon = 0
    for (const size of Array.from(new Set(pools))) {
      if (size <= 0) continue
      pigeon = Math.max(pigeon, Math.ceil(pools.filter(x => x <= size).length / size))
    }
    const cap = Math.max(share, pigeon)
    return Array.from(counts).filter(([, n]) => n > cap)
      .map(([k, n]) => ({ rule_id: 'INV-PLAN-QUALITY-VARIETY-FULL-PLAN', week: PLAN, day: null, detail: `${k} ${n} times over ${cap}` }))
  },
}
Object.assign(PREDICATES, BATCH_5)

/** §9 (+ Am. 3): the long run's minute ceiling: a race distance's cap, lowered by any injury on the profile. One
 *  owner for every verifier rule that needs it (the race distance is passed, since one rule reads it from meta). */
function longCapMinsFor(km: number, profile: RunnerProfile): number {
  return Math.min(GENERATION_CONFIG.LONG_RUN_CAP_MINUTES[raceDistanceKey(km)], ...injuryLongCaps(profile).map(c => c.mins))
}
/** §9 Am. 3: the injury ceilings in force. Recency clause: one the runner says last flared up over a year ago is out. */
function injuryLongCaps(profile: RunnerProfile): { key: string; mins: number }[] {
  const injuries = profile.injuries?.value ?? []
  const recency = (profile.injury_recency?.value ?? {}) as Record<string, string | undefined>
  const lifts = GENERATION_CONFIG.INJURY_LIMITS_LIFTED_AFTER_A_YEAR as Record<string, readonly string[] | undefined>
  return Object.entries(GENERATION_CONFIG.LONG_RUN_CAP_MINUTES_BY_INJURY)
    .filter(([k]) => hasInjuryKeyword(injuries, k))
    .filter(([k]) => !(recency[k] === 'over_a_year' && lifts[k]?.includes('long_run_time_cap')))
    .map(([key, m]) => ({ key, mins: m as number }))
}
const longCapMins = (input: GeneratorInput, profile: RunnerProfile) => longCapMinsFor(input.race_distance_km, profile)

const BATCH_6: Partial<Record<RuleId, Predicate>> = {
  // §55 Am. 1: the plan's VDOT is one a human can have.
  'INV-PLAN-VDOT-PLAUSIBLE': plan => {
    const vdot = (plan.meta as { vdot?: number }).vdot
    return typeof vdot === 'number' && Number.isFinite(vdot) && vdot > BENCHMARK_VDOT_MAX
      ? [{ rule_id: 'INV-PLAN-VDOT-PLAUSIBLE', week: PLAN, day: null, detail: `vdot ${vdot.toFixed(1)}` }] : []
  },

  // §9: a main-week long run stays under its minute ceiling.
  'INV-PLAN-LONG-CAP-MINS': (plan, { input, profile }) => {
    const cap = longCapMins(input, profile)
    return plan.weeks.filter(w => governed(w) && w.n > 0).flatMap(w => {
      const long = running(w).find(x => isLongRun(x.session))
      return long?.session.duration_mins != null && long.session.duration_mins > cap
        ? [{ rule_id: 'INV-PLAN-LONG-CAP-MINS', week: w.n, day: long.day, detail: `${long.session.duration_mins} min over ${cap}` }] : []
    })
  },

  // §9 Am. 3 recency: an injury's long-run ceiling is lifted only where the RUNNER answered "over a year ago". A plan whose
  // own stamp claims that answer without the runner giving it, or whose long run passes a ceiling still in force, fails.
  'INV-PLAN-INJURY-RECENCY-SCOPE': (plan, { profile }) => {
    const R = 'INV-PLAN-INJURY-RECENCY-SCOPE' as RuleId
    const said = (profile.injury_recency?.value ?? {}) as Record<string, string | undefined>
    const stamped = (plan.meta.injury_recency ?? {}) as Record<string, string | undefined>
    const out: Raw[] = Object.keys(stamped).filter(k => stamped[k] === 'over_a_year' && said[k] !== 'over_a_year')
      .map(k => ({ rule_id: R, week: PLAN, day: null, detail: `the plan says ${k} settled over a year ago and the runner did not` }))
    for (const { key, mins } of injuryLongCaps(profile)) {
      for (const w of plan.weeks.filter(x => governed(x) && x.n > 0)) {
        const long = running(w).find(x => isLongRun(x.session))
        if (long?.session.duration_mins != null && long.session.duration_mins > mins) {
          out.push({ rule_id: R, week: w.n, day: long.day, detail: vs(`${key} ceiling still in force`, long.session.duration_mins, mins) })
        }
      }
    }
    return out
  },

  // §24: a time-targeted half or marathon's peak long run reaches its share of the race distance, or the
  // minute ceiling's worth of easy running if that is lower (less one rounding step). Not on maintenance.
  'INV-PLAN-PEAK-LR-RACE-RATIO': (plan, ctx) => {
    const { input, profile } = ctx
    const key = raceDistanceKey(input.race_distance_km)
    if (profile.race.goal !== 'time_target' || (key !== 'HM' && key !== 'MARATHON') || plan.meta.volume_profile === 'maintenance') return []
    const peaks = plan.weeks.filter(w => w.phase === 'peak' && w.type !== 'deload')
    if (!peaks.length) return []
    const longs = peaks.map(w => Object.values((w.sessions ?? {}) as Record<string, Session | undefined>).find(x => !!x && isLongRun(x)))
    const lrKm = longs.map(long => !long ? 0 : long.distance_km != null ? long.distance_km : sessionKmSelfPaced(long))
    if (lrKm.some(k => k == null)) return []
    const peakKm = Math.max(...(lrKm as number[]))
    const peakLong = longs[(lrKm as number[]).indexOf(peakKm)]
    // A DURATION-ANCHORED run's own pace: it was sized in minutes by the planner's easy pace, which can be slower than
    // the one `pricingEasyPace` re-derives (296 beginner half/full plans read 16.0 km "under 16.4"). Never a
    // distance-anchored run's: a run too short for its minutes would lower its own floor (code review).
    const ownPace = peakLong?.distance_km == null && peakLong?.duration_mins != null && peakKm > 0 ? peakLong.duration_mins / peakKm : 0
    // §24 Am. 2 (FOUNDER-PLAN-REVIEW-01 Q4): the cap is priced at the easy pace the planner caps the long run at,
    // not inferred from the FIRST peak week's hours over the BIGGEST long run (a different week, with faster race-pace
    // segments), which put this runner's cap at 31.7 km against the planner's 30.3.
    const hrs = peaks[0].long_run_hrs ?? 0
    // The SLOWER of the two: the question is whether the cap could have held the run, so a faster re-derived pace may
    // not manufacture a shortfall the planner's own pricing could not have closed.
    const pace = Math.max(pricingEasyPace(plan, ctx) ?? (peakKm > 0 && hrs > 0 ? (hrs * 60) / peakKm : 7), ownPace)
    const capKm = longCapMins(input, profile) / Math.max(pace, 1)
    const need = Math.min(input.race_distance_km * GENERATION_CONFIG.PEAK_LR_RATIO_VS_RACE[key], capKm) - GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM
    return peakKm + 0.01 < need ? [{ rule_id: 'INV-PLAN-PEAK-LR-RACE-RATIO', week: PLAN, day: null, detail: `peak long run ${peakKm.toFixed(1)} km under ${need.toFixed(1)} km` }] : []
  },
}
Object.assign(PREDICATES, BATCH_6)

type Meta = Record<string, unknown>

const BATCH_7: Partial<Record<RuleId, Predicate>> = {
  // §44: every plan states its prep-time status, and a warned plan states its warning and alternatives.
  'INV-PLAN-PREP-TIME-STATUS-ANNOTATED': plan => {
    const m = plan.meta
    const out: Raw[] = []
    if (!m.prep_time_status) out.push({ rule_id: 'INV-PLAN-PREP-TIME-STATUS-ANNOTATED', week: PLAN, day: null, detail: 'no prep_time_status' })
    // Two conditions, two details, so each can be shown to fire on its own (code review).
    if (m.prep_time_status === 'warned' && !m.prep_time_warning) out.push({ rule_id: 'INV-PLAN-PREP-TIME-STATUS-ANNOTATED', week: PLAN, day: null, detail: 'warned without its warning' })
    // 🔴 ADR027-B3-STRICT-01 / sitting B8 — AN EMPTY LIST IS NO ALTERNATIVES. `validatePlan` tests
    // `!prep_time_alternatives`, and `[]` is truthy in JS, so a plan warned about its prep time
    // with an EMPTY alternatives array satisfied the rule that exists to make sure the runner is
    // offered a way forward. The board ruled it a defect. Same shape as `?? 0` standing in for a
    // measurement: the field is present and says nothing.
    else if (m.prep_time_status === 'warned' && !m.prep_time_alternatives?.length) out.push({ rule_id: 'INV-PLAN-PREP-TIME-STATUS-ANNOTATED', week: PLAN, day: null, detail: 'warned without its alternatives' })
    return out
  },

  // §44: every plan states its difficulty band…
  'INV-PLAN-DIFFICULTY-ANNOTATED': plan => plan.meta.difficulty_band ? []
    : [{ rule_id: 'INV-PLAN-DIFFICULTY-ANNOTATED', week: PLAN, day: null, detail: 'no difficulty_band' }],

  // …and never reads easier than its own warnings: warned means very demanding; input-constrained or a declared
  // shortfall means not comfortable.
  'INV-PLAN-DIFFICULTY-NEVER-FRONTS-UNSAFE': plan => {
    const m = plan.meta
    if (!m.difficulty_band) return []
    const out: Raw[] = []
    const f = (detail: string) => out.push({ rule_id: 'INV-PLAN-DIFFICULTY-NEVER-FRONTS-UNSAFE', week: PLAN, day: null, detail })
    if (m.prep_time_status === 'warned' && m.difficulty_band !== 'very_demanding') f('warned plan not very demanding')
    if (m.compression_classification === 'constrained_by_inputs' && m.difficulty_band === 'comfortable') f('constrained plan reads comfortable')
    if ([m.long_run_shortfall_note, m.peak_shortfall_note, m.volume_shortfall_note].some(Boolean) && m.difficulty_band === 'comfortable') f('shortfall declared, reads comfortable')
    return out
  },

  // §50 Am.: the plan's age is the one it was built with, never invented, and a plan built with no age says so.
  // ⚠️ PORTED FAITHFULLY, INCLUDING A DUPLICATION: validatePlan runs this inside its per-week loop, so it raises
  // the same finding once per governed week, all at the first week's n. Raised, not changed.
  'INV-PLAN-NO-INVENTED-AGE': (plan, { input }) => {
    const age = input.age, meta = plan.meta as unknown as Meta
    const has = typeof age === 'number' && Number.isFinite(age)
    const week = plan.weeks[0]?.n ?? 1
    const once: Raw[] = []
    if (has && meta.age != null && meta.age !== age) once.push({ rule_id: 'INV-PLAN-NO-INVENTED-AGE', week, day: null, detail: 'meta age differs from the input' })
    if (!has && meta.age != null) once.push({ rule_id: 'INV-PLAN-NO-INVENTED-AGE', week, day: null, detail: 'meta age with no input age' })
    if (!has && !meta.hr_assumption_note) once.push({ rule_id: 'INV-PLAN-NO-INVENTED-AGE', week, day: null, detail: 'no age and no assumption note' })
    // 🔴 ADR027-B3-STRICT-01 / sitting B7 — ONCE PER PLAN, which is a deliberate divergence from
    // `validatePlan`. The age is a property of the RUNNER, not of a week: the old checker repeats
    // the identical finding (same code, same `week`, same message) once per governed week, so a
    // 15-week plan with one fabricated age reports fifteen violations of one fact. Measured on a
    // half-marathon plan: **15 findings from each checker, all keyed w1**, which is also why
    // agreement was green on it — both were wrong the same way.
    //
    // ⚠️ `plan.weeks.filter(governed)` is KEPT as the gate, not deleted: the rule is still scoped
    // to plans that have a governed week at all, so a pure maintenance or base-build plan stays
    // silent here exactly as before. What changes is that it is reported once, not per week.
    return plan.weeks.some(governed) ? once : []
  },

  // §50: the plan names its HR method, and any method but Karvonen carries an assumption note.
  'INV-PLAN-HR-ASSUMPTIONS-SURFACED': plan => {
    const method = plan.meta.hr_zone_method
    if (!method) return [{ rule_id: 'INV-PLAN-HR-ASSUMPTIONS-SURFACED', week: PLAN, day: null, detail: 'no hr_zone_method' }]
    return method !== 'karvonen' && !plan.meta.hr_assumption_note
      ? [{ rule_id: 'INV-PLAN-HR-ASSUMPTIONS-SURFACED', week: PLAN, day: null, detail: `no assumption note for ${method}` }] : []
  },

  // §50: a max HR below the age estimate is a floor unless the runner confirmed it.
  'INV-PLAN-MAX-HR-NOT-BELOW-ESTIMATE-FLOOR': plan => {
    const { hr_derived_max: d, hr_estimated_max: e, hr_max_source: src } = plan.meta
    return typeof d === 'number' && typeof e === 'number' && d < e && src !== 'user_confirmed'
      ? [{ rule_id: 'INV-PLAN-MAX-HR-NOT-BELOW-ESTIMATE-FLOOR', week: PLAN, day: null, detail: `${d} below the ${e} estimate` }] : []
  },

  // §78: every listed recalibration week exists and holds a time trial.
  'INV-PLAN-RECALIBRATION-HAS-SESSION': plan => (plan.meta.recalibration_weeks ?? []).flatMap(n => {
    const w = plan.weeks.find(x => x.n === n)
    if (!w) return [{ rule_id: 'INV-PLAN-RECALIBRATION-HAS-SESSION', week: n, day: null, detail: 'listed week does not exist' }]
    return daysOf(w).some(x => x.session && isTimeTrial(x.session)) ? []
      : [{ rule_id: 'INV-PLAN-RECALIBRATION-HAS-SESSION', week: n, day: null, detail: 'no time trial' }]
  }),

  // §78 Am. 2 / §7: a time trial sits at least the configured number of days from the long run.
  'INV-PLAN-TT-LONG-RUN-SPACING': plan => {
    const min = GENERATION_CONFIG.RECALIBRATION_TIME_TRIAL.min_gap_days_from_long_run
    return plan.weeks.flatMap(w => {
      const entries = daysOf(w)
      const long = entries.find(x => !!x.session && isLongRun(x.session))
      if (!long) return []
      // The circular day gap, computed HERE (code review): `dayGap` is the producer's own placement predicate.
      //
      // 🔴 ADR027-B3-STRICT-01 / sitting B9 — A NON-DAY KEY IS UNVERIFIED, NOT AN ARBITRARY GAP.
      // `DAYS.indexOf` returns **-1** for a session stored under a key that is not a weekday, and
      // the arithmetic carries on: against a Thursday long run that is `min(|-1-3|, 7-4)` = **3
      // days**, a number computed from a sentinel and indistinguishable from a real measurement.
      // Depending on `min_gap_days_from_long_run` it either invents a violation or hides one. The
      // board: *"Unverified, not an arbitrary gap."*
      const gap = (a: string, b: string): number | null => {
        const ia = DAYS.indexOf(a as VerifierDay), ib = DAYS.indexOf(b as VerifierDay)
        if (ia < 0 || ib < 0) return null
        const d = Math.abs(ia - ib); return Math.min(d, 7 - d)
      }
      return entries.filter(x => { const g = x.session && isTimeTrial(x.session) ? gap(x.day, long.day) : null; return g != null && g < min })
        .map(() => ({ rule_id: 'INV-PLAN-TT-LONG-RUN-SPACING', week: w.n, day: null, detail: 'time trial beside the long run' }))
    })
  },
}
Object.assign(PREDICATES, BATCH_7)

const BATCH_8: Partial<Record<RuleId, Predicate>> = {
  // §40c: when the weekday cap materially binds (most weekday easy runs pinned at it) and costs enough
  // volume, the plan says so.
  'INV-PLAN-VOLUME-SHORTFALL-DECLARED': (plan, { input }) => {
    if (!input.max_weekday_mins) return []
    let easy = 0, pinned = 0
    for (const w of plan.weeks.filter(x => x.type !== 'deload' && x.type !== 'race' && x.badge !== 'deload')) {
      for (const { day, session: s } of daysOf(w)) {
        if (!s || s.type !== 'easy' || day === 'sat' || day === 'sun') continue
        easy++
        const cap = input.day_budgets?.[day as 'mon'] ?? input.max_weekday_mins
        if ((s.duration_mins ?? 0) >= cap - 1) pinned++
      }
    }
    const binding = easy > 0 && pinned / easy >= GENERATION_CONFIG.VOLUME_SHORTFALL_PINNED_SHARE
    const costly = (plan.meta.volume_shortfall_pct ?? 0) >= GENERATION_CONFIG.VOLUME_SHORTFALL_NOTE_THRESHOLD_PCT
    return binding && costly && !plan.meta.volume_shortfall_note
      ? [{ rule_id: 'INV-PLAN-VOLUME-SHORTFALL-DECLARED', week: PLAN, day: null, detail: `binding weekday cap, no shortfall note: ${pinned} of ${easy} weekday easy runs pinned` }] : []
  },

  // §82: a plan held at the easy floor for enough weeks is a declared maintenance profile with its note.
  'INV-PLAN-EASY-FLOOR-PROTECTION-DECLARED': plan => {
    const held = plan.weeks.filter(w => daysOf(w).some(x => x.session?.floor_protected)).length
    if (held < GENERATION_CONFIG.EASY_RUN_FLOOR_PROTECTION_MAINTENANCE_WEEKS) return []
    return plan.meta.volume_profile !== 'maintenance' || !plan.meta.volume_constraint_note
      ? [{ rule_id: 'INV-PLAN-EASY-FLOOR-PROTECTION-DECLARED', week: PLAN, day: null, detail: `${held} floor-held weeks, not declared` }] : []
  },

  // §9 Am. 4–5: a HELD long run (stamped `long_run_held`) sits in a base or build (`LONG_RUN_HOLD_PHASES`)
  // loading week of an eligible plan, is no
  // longer than the runner's demonstrated run, no more than LONG_RUN_HOLD_MAX_SHARE_PCT of its week, and no
  // longer than the plan's longest unheld build/peak long run; the deload after it is not longer. Reads the stamp,
  // the input and config, never the producer.
  'INV-PLAN-HELD-LONG-RUN-BOUNDED': (plan, ctx) => {
    const { input } = ctx
    const out: Raw[] = []
    const prec = GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM
    const eligible = plan.meta.fresh_return_active !== true && injuriesOf(ctx).length === 0
      // Re-derived from the input and config, never imported from the producer (ADR-027 B3 independence).
      && ['HM', 'MARATHON'].includes(raceDistanceKey(raceKm(ctx)))
      && input.longest_recent_run_km - input.current_weekly_km * GENERATION_CONFIG.LONG_RUN_PCT_OF_WEEKLY_VOLUME.base / 100
        >= GENERATION_CONFIG.LONG_RUN_PROGRESSION_CAP_ABS_KM
    const deload = (w: Week | undefined) => !!w && (w.type === 'deload' || w.badge === 'deload')
    const longOf = (w: Week) => daysOf(w).map(x => x.session).find((x): x is Session => !!x && isLongRun(x))
    // Unheld build/peak long runs only: since §9 Am. 5 a held build week is itself in that set, and a max
    // that contains the run it bounds can never be exceeded by it (code review).
    // §45 Am. 4: a softened run is compared at its planned size.
    const planned = (l: Session | undefined) => (l?.distance_km ?? 0) / (l?.softened_to ?? 1)
    const laterPeak = Math.max(0, ...plan.weeks
      .filter(w => (w.phase === 'build' || w.phase === 'peak') && !deload(w))
      .map(w => longOf(w))
      .filter(l => !l?.long_run_held)
      .map(l => planned(l)))
    plan.weeks.forEach((w, i) => {
      for (const { day, session } of daysOf(w)) {
        if (!session?.long_run_held) continue
        const km = session.distance_km
        const why = !eligible ? 'plan not eligible (fresh return, injury history, distance or gap)'
          : w.n < 1 || !GENERATION_CONFIG.LONG_RUN_HOLD_PHASES.includes(w.phase ?? 'base') || deload(w) ? `not a held-phase loading week (${w.phase ?? 'base'})`
          : km == null ? 'held long run has no distance (a duration-anchored plan is never held)'
          : km > input.longest_recent_run_km + 1e-9 ? `${km} km above the demonstrated ${input.longest_recent_run_km} km`
          : km > w.weekly_km * GENERATION_CONFIG.LONG_RUN_HOLD_MAX_SHARE_PCT / 100 + prec
            ? `${km} km is over ${GENERATION_CONFIG.LONG_RUN_HOLD_MAX_SHARE_PCT}% of a ${w.weekly_km} km week`
          : km > laterPeak + 1e-9 ? `${km} km is longer than the plan's build/peak long run (${laterPeak} km)`
          : null
        if (why) { out.push({ rule_id: 'INV-PLAN-HELD-LONG-RUN-BOUNDED', week: w.n, day: day as VerifierDay, detail: why }); continue }
        const next = plan.weeks[i + 1]
        const nextKm = next && deload(next) ? longOf(next)?.distance_km : null
        if (nextKm != null && nextKm > planned(session) + 1e-9)
          out.push({ rule_id: 'INV-PLAN-HELD-LONG-RUN-BOUNDED', week: next.n, day: null,
            detail: `the deload's long run (${nextKm} km) is longer than the held run (${km} km) before it` })
      }
    })
    return out
  },

  // §29 / §37: the plan declares a fresh return exactly when the input says so (explicitly, or by the deep-
  // training-age, low-volume heuristic).
  'INV-PLAN-FRESH-RETURN-GATE': (plan, { input }) => {
    const explicit = input.weeks_at_current_volume !== undefined && input.weeks_at_current_volume < GENERATION_CONFIG.FRESH_RETURN_WEEKS_THRESHOLD
    const heuristic = (input.training_age === '2-5yr' || input.training_age === '5yr+')
      && input.current_weekly_km < GENERATION_CONFIG.HEURISTIC_FRESH_RETURN_WEEKLY_KM
      && input.longest_recent_run_km < GENERATION_CONFIG.HEURISTIC_FRESH_RETURN_LONG_RUN_KM
    return (explicit || heuristic) !== (plan.meta.fresh_return_active === true)
      ? [{ rule_id: 'INV-PLAN-FRESH-RETURN-GATE', week: PLAN, day: null, detail: 'fresh return declared against the inputs' }] : []
  },

  // §31: the compression class is stated, agrees with the two shortfall flags, and an input-constrained plan
  // does not read comfortable. One finding at most, in that order.
  'INV-PLAN-COMPRESSION-CLASSIFICATION': plan => {
    const c = plan.meta.compression_classification
    const short = plan.meta.time_compressed === true || plan.meta.volume_constrained === true
    const f = (detail: string) => [{ rule_id: 'INV-PLAN-COMPRESSION-CLASSIFICATION' as RuleId, week: PLAN, day: null, detail }]
    if (c === undefined) return f('no compression_classification')
    if ((c === 'optimal') !== !short) return f('class disagrees with the shortfall flags')
    if (c === 'constrained_by_inputs' && plan.meta.difficulty_band === 'comfortable') return f('constrained class reads comfortable')
    return []
  },

  // §101: the two compression flags are both stated, and the legacy `compressed` equals their OR.
  'INV-PLAN-COMPRESSION-SPLIT': plan => {
    const t = plan.meta.time_compressed, v = plan.meta.volume_constrained
    if (typeof t !== 'boolean' || typeof v !== 'boolean') return [{ rule_id: 'INV-PLAN-COMPRESSION-SPLIT', week: PLAN, day: null, detail: 'split flags not both stated' }]
    return plan.meta.compressed !== undefined && plan.meta.compressed !== (t || v)
      ? [{ rule_id: 'INV-PLAN-COMPRESSION-SPLIT', week: PLAN, day: null, detail: 'compressed is not the OR of the split' }] : []
  },

  // §57: enough uncovered runway before the plan is declared with its note.
  'INV-PLAN-UNCOVERED-RUNWAY-DECLARED': plan => {
    const u = plan.meta.uncovered_runway_weeks
    return typeof u === 'number' && u >= GENERATION_CONFIG.FOUNDATION_UNCOVERED_WEEKS_NOTE_THRESHOLD && !plan.meta.uncovered_runway_note
      ? [{ rule_id: 'INV-PLAN-UNCOVERED-RUNWAY-DECLARED', week: PLAN, day: null, detail: `${u} uncovered weeks, no note` }] : []
  },
}
Object.assign(PREDICATES, BATCH_8)

const BATCH_9: Partial<Record<RuleId, Predicate>> = {
  // §89: early quality onset only for a ready runner: no injury, regular recent quality, a deep training age, and
  // an intensity level above beginner. One finding however many conditions fail.
  // 🔴 ADR027-B3-STRICT-01 / sitting B4 — THE VETO READS THE RUNNER, NOT THE PLAN'S LABEL FOR
  // THEM (Willy, binding). `validatePlan` resolves the level as
  // `meta.fitness_intensity_level ?? input.user_declared_level ?? meta.fitness_level` — a chain of
  // SELF-LABELS, and a beginner plan leaves the first unset. So a runner who DECLARED a higher
  // level and was ASSESSED beginner walks straight through the beginner veto on their own
  // declaration, and §89's whole point is that early quality onset is for a demonstrably ready
  // runner. The previous batch ported the hole faithfully and raised it; this is the ruling.
  //
  // 🔴 `assessed_intensity`, NOT `intensity`, AND THE BOARD'S WORDS WERE PRECISE WHERE I WAS NOT.
  // The profile carries BOTH: the assessed level comes from the two-signal model, and the resolved
  // one is `declaredLevel ?? assessedIntensity` — the runner's claim when they made one. I wrote
  // the resolved field first, which is the exact hole this ruling closes, so the fix would have
  // read differently and changed nothing. The ruling says "the L1 profile's ASSESSED intensity
  // level". A declaration binds structure downward only; it cannot promote a runner past an
  // assessment, and that is also why the old chain's ORDER made things worse rather than better —
  // the fallback it reached for was the claim.
  //
  // ⚠️ The two-signal model is cited by name rather than by section number here: a § in this
  // comment is read as a CITATION by `verifierComments.test.ts`, which requires it to be the
  // rule's own principle, and this rule's is §89.
  'INV-PLAN-EARLY-ONSET-GATED': (plan, { input, profile }) => {
    if (!plan.meta.early_quality_onset) return []
    const deep = input.training_age === '2-5yr' || input.training_age === '5yr+'
    const level = profile.levels.assessed_intensity.value
    const fails = (input.injury_history ?? []).length > 0 || input.recent_quality_training !== 'regular'
      || !deep || level === 'beginner'
    return fails ? [{ rule_id: 'INV-PLAN-EARLY-ONSET-GATED', week: PLAN, day: null, detail: 'early onset for a runner who is not ready' }] : []
  },

  // §96: a runner who overdoes hard sessions never gets early onset.
  // §96 Am. 1: and their Zone 2 ceiling cue sits on every wholly easy long run, never on one that finishes faster. WARN, not
  // error: the cue is a note, and a later change to the week (an adjustment, an older plan) must not be refused over it.
  'INV-PLAN-OVERDO-BRAKE': (plan, { input }) => {
    if (input.hard_session_relationship !== 'overdo') return []
    const R = 'INV-PLAN-OVERDO-BRAKE' as RuleId
    const out: Raw[] = plan.meta.early_quality_onset ? [{ rule_id: R, week: PLAN, day: null, detail: 'early onset for an overdo runner' }] : []
    for (const w of plan.weeks.filter(x => governed(x) && x.n > 0)) {
      for (const { day, session: s } of running(w)) {
        if (!isLongRun(s)) continue
        const easyThroughout = s.lr_segment_pace == null && Math.max(0, ...zonesIn(s.zone)) <= 2 && !/negative.split/i.test(s.label ?? '')
        const cued = (s.coach_notes ?? []).some(isZ2CeilingCue)
        if (easyThroughout !== cued) {
          out.push({ rule_id: R, week: w.n, day, severity: 'warn', detail: cued ? 'easy cue on a long run with a faster finish' : 'easy long run without the cue for an overdo runner' })
        }
      }
    }
    return out
  },

  // §91: base weeks (plus foundation credit) meet the floor; a gated early onset at a short distance has its own.
  'INV-PLAN-ONRAMP-FLOOR': (plan, { input }) => {
    const ramp = plan.weeks.filter(w => w.n >= 1 && w.phase === 'base').length + (plan.meta.foundation_weeks_planned ?? 0)
    const short = plan.meta.early_quality_onset
      && (GENERATION_CONFIG.ONSET_SHORT_ONRAMP_DISTANCES as readonly string[]).includes(raceDistanceKey(input.race_distance_km))
    const floor = short ? GENERATION_CONFIG.MIN_ONRAMP_WEEKS_GATED : GENERATION_CONFIG.MIN_BASE_WEEKS_FLOOR
    return ramp < floor ? [{ rule_id: 'INV-PLAN-ONRAMP-FLOOR', week: PLAN, day: null, detail: `${ramp} on-ramp weeks under ${floor}` }] : []
  },

  // §119 Am. 1: a short opening block is stamped exactly when it is noted, and never one without the other.
  'INV-PLAN-SHORT-OPENING-BLOCK-DECLARED': plan => {
    const stamp = plan.meta.short_opening_block_weeks
    const has = Array.isArray(stamp) && stamp.length > 0
    const note = typeof plan.meta.short_opening_block_note === 'string' && plan.meta.short_opening_block_note.length > 0
    if (has === note) return []
    return [{ rule_id: 'INV-PLAN-SHORT-OPENING-BLOCK-DECLARED', week: has ? (stamp![0] as number) : PLAN, day: null,
      detail: has ? 'stamped short block with no note' : 'note with no stamp' }]
  },

  // §24 Am. 1: a time-targeted half or marathon never declares a long-run floor miss that is only a rounding step.
  'INV-PLAN-LR-FLOOR-NOT-ROUNDING': (plan, { input, profile }) => {
    const key = raceDistanceKey(input.race_distance_km)
    if (profile.race.goal !== 'time_target' || (key !== 'HM' && key !== 'MARATHON')) return []
    const m = /Peak long run ([\d.]+) km is below the ([\d.]+) km floor/.exec(plan.meta.volume_constraint_note ?? '')
    if (!m) return []
    const short = Number(m[2]) - Number(m[1])
    return Number.isFinite(short) && short > 0 && short < GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM - 0.05
      ? [{ rule_id: 'INV-PLAN-LR-FLOOR-NOT-ROUNDING', week: PLAN, day: null, detail: `a ${short.toFixed(2)} km miss declared` }] : []
  },

  // §79: an intensity re-entry with no VO2 session in the plan says why.
  'INV-PLAN-REENTRY-OMISSION-DECLARED': plan => {
    if (!plan.meta.intensity_reentry_active) return []
    const vo2 = plan.weeks.some(w => w.n >= 1 && daysOf(w).some(x => x.session && x.session.type === 'quality' && isVo2maxSession(x.session, V1_SESSION_CATALOGUE)))
    return !vo2 && !plan.meta.intensity_reentry_omission_note
      ? [{ rule_id: 'INV-PLAN-REENTRY-OMISSION-DECLARED', week: PLAN, day: null, detail: 're-entry with no VO2 session and no note' }] : []
  },
}
Object.assign(PREDICATES, BATCH_9)

const longRuns = (plan: Plan, keep: (w: Week) => boolean) => plan.weeks.filter(keep).flatMap(w =>
  daysOf(w).filter((x): x is { day: VerifierDay; session: Session } => !!x.session && isLongRun(x.session)).map(x => ({ w, ...x })))
const longKm = (w: Week) => {
  const s = Object.values((w.sessions ?? {}) as Record<string, Session | undefined>).find(x => !!x && isLongRun(x))
  return s ? sessionKmSelfPaced(s) ?? 0 : 0
}

const BATCH_10: Partial<Record<RuleId, Predicate>> = {
  // §107: a time-targeted 5K to marathon build or peak long run at "Zone 2–3" records the segment pace it implies.
  'INV-PLAN-LR-SEGMENT-RECORDED': (plan, { input, profile }) => {
    const key = raceDistanceKey(input.race_distance_km)
    if (profile.race.goal !== 'time_target' || !['5K', '10K', 'HM', 'MARATHON'].includes(key)) return []
    return longRuns(plan, w => (w.phase === 'peak' || w.phase === 'build') && w.type !== 'deload')
      .filter(x => x.session.zone === 'Zone 2\u20133' && !x.session.lr_segment_pace)
      .map(x => ({ rule_id: 'INV-PLAN-LR-SEGMENT-RECORDED', week: x.w.n, day: x.day, detail: 'Zone 2-3 long run with no segment pace' }))
  },

  // §24c: no race-pace segment in a 5K/10K build-phase long run.
  'INV-PLAN-BUILD-LR-SEGMENT-CAP': (plan, { input, profile }) => {
    const key = raceDistanceKey(input.race_distance_km)
    if (profile.race.goal !== 'time_target' || (key !== '5K' && key !== '10K')) return []
    return longRuns(plan, w => w.phase === 'build' && w.type !== 'deload').filter(x => x.session.lr_segment_pace)
      .map(x => ({ rule_id: 'INV-PLAN-BUILD-LR-SEGMENT-CAP', week: x.w.n, day: x.day, detail: 'segment in a build long run' }))
  },

  // §24d: a finish goal has no race-pace segments in its long runs.
  'INV-PLAN-FINISH-GOAL-LR-CAP': (plan, { profile }) => profile.race.goal !== 'finish' ? []
    : longRuns(plan, () => true).filter(x => x.session.lr_segment_pace)
      .map(x => ({ rule_id: 'INV-PLAN-FINISH-GOAL-LR-CAP', week: x.w.n, day: x.day, detail: 'segment on a finish goal' })),

  // §24e: an ultra's long runs carry no pace segments.
  'INV-PLAN-ULTRA-NO-PACE-SEGMENTS': (plan, { input }) => {
    const key = raceDistanceKey(input.race_distance_km)
    if (key !== '50K' && key !== '100K') return []
    return longRuns(plan, () => true).filter(x => x.session.lr_segment_pace)
      .map(x => ({ rule_id: 'INV-PLAN-ULTRA-NO-PACE-SEGMENTS', week: x.w.n, day: x.day, detail: 'segment in an ultra long run' }))
  },

  // §106: the delivered peak is at least PEAK_FLOOR_VS_START_RATIO of the stated start (race weeks aside).
  'INV-PLAN-PEAK-NOT-BELOW-START': (plan, { input }) => {
    const start = input.current_weekly_km
    const weeks = plan.weeks.filter(w => w.phase !== 'foundation' && w.type !== 'deload' && w.type !== 'race'
      && !daysOf(w).some(x => x.session?.type === 'race'))
    if (!(start != null && start > 0) || !weeks.length) return []
    const peak = Math.max(...weeks.map(w => w.weekly_km))
    const floor = start * GENERATION_CONFIG.PEAK_FLOOR_VS_START_RATIO
    return peak + 0.5 < floor ? [{ rule_id: 'INV-PLAN-PEAK-NOT-BELOW-START', week: PLAN, day: null, detail: `peak ${peak} km under ${floor.toFixed(1)} km` }] : []
  },

  // §20: with a benchmark, the raw VDOT is never below the training anchor (the anchor is the discounted value).
  'INV-PLAN-VDOT-RAW-EXCEEDS-ANCHOR': (plan, { input }) => {
    const { vdot, vdot_training_anchor: anchor } = plan.meta
    return input.benchmark && vdot !== undefined && anchor !== undefined && vdot < anchor - 0.05
      ? [{ rule_id: 'INV-PLAN-VDOT-RAW-EXCEEDS-ANCHOR', week: PLAN, day: null, detail: `raw ${vdot} below anchor ${anchor}` }] : []
  },

  // §6 / §9: a taper long run is never longer than the peak's, beyond a tolerance.
  'INV-PLAN-TAPER-LR-NOT-ABOVE-PEAK': plan => {
    const weeks = plan.weeks.filter(w => w.n > 0 && w.type !== 'race' && w.type !== 'deload')
    const peak = Math.max(0, ...weeks.filter(w => w.phase === 'peak').map(longKm))
    if (!(peak > 0)) return []
    return weeks.filter(w => w.phase === 'taper' && longKm(w) > peak + GENERATION_CONFIG.TAPER_LR_VS_PEAK_TOLERANCE_KM)
      .map(w => ({ rule_id: 'INV-PLAN-TAPER-LR-NOT-ABOVE-PEAK', week: w.n, day: null, detail: vs('taper long run above the peak', longKm(w), peak) }))
  },

  // §32: a long enough plan points at a tune-up race somewhere, and §32 Am. 2: never within a week of a time
  // trial. Where every build week is a deload, beside a trial or ramp-warned (Am. 1), the amendments say none, so
  // absence is right. CONDITIONAL severity: the two Am. 2 / presence arms warn, the Am. 1 arm is an error.
  'INV-PLAN-TUNE-UP-CALLOUT': (plan, ctx) => {
    const main = plan.weeks.filter(w => w.n >= 1)
    const gap = GENERATION_CONFIG.TUNE_UP_MIN_WEEKS_FROM_TIME_TRIAL
    const tt = main.filter(w => w.type !== 'race' && Object.values(w.sessions).some(s => !!s && isTimeTrial(s))).map(w => w.n)
    const beside = (n: number) => tt.some(t => Math.abs(t - n) < gap)
    const out: Raw[] = main.filter(w => !!w.tune_up_callout && beside(w.n))
      .map(w => ({ rule_id: 'INV-PLAN-TUNE-UP-CALLOUT', week: w.n, day: null, severity: 'warn' as const, detail: 'tune-up beside a time trial' }))
    // §32 Am. 1 (Coaching Board 2026-11-20): never on a week a ramp check warns. An ERROR, because the producer can
    // always comply by moving it or omitting it (`placeTuneUpClearOfRamp`). The warned weeks are the ramp checks'
    // own findings on THIS plan, never a second reading of the volumes.
    // A crashed ramp check is reported UNVERIFIED by its own rule; it must not make this one unverified too, so the
    // Am. 1 arm is skipped rather than guessed (code review, 2026-12-07).
    let warned = new Set<number>()
    try {
      warned = new Set([...PREDICATES['INV-PLAN-DELIVERED-RAMP']!(plan, ctx), ...PREDICATES['INV-PLAN-INJURY-CAP-DELIVERED']!(plan, ctx)]
        .filter(f => f.week > 0).map(f => f.week))
    } catch { /* the ramp rule reports its own crash */ }
    out.push(...main.filter(w => !!w.tune_up_callout && warned.has(w.n))
      .map(w => ({ rule_id: 'INV-PLAN-TUNE-UP-CALLOUT' as const, week: w.n, day: null, severity: 'error' as const, detail: 'tune-up on a ramp-warned week' })))
    const eligible = main.some(w => w.phase === 'build' && w.type !== 'deload' && w.badge !== 'deload' && !beside(w.n) && !warned.has(w.n))
    if (main.length >= GENERATION_CONFIG.TUNE_UP_MIN_PLAN_WEEKS && eligible && !main.some(w => !!w.tune_up_callout))
      out.push({ rule_id: 'INV-PLAN-TUNE-UP-CALLOUT', week: PLAN, day: null, severity: 'warn', detail: 'no tune-up callout' })
    return out
  },
}
Object.assign(PREDICATES, BATCH_10)

/** The placeholder vocabulary §-ruled copy must never carry, and an unresolved template token. */
const PLACEHOLDERS = ['Target Race', 'TBD', 'undefined', 'null']
const TOKEN_RE = /\{\{[^}]*\}\}/

const BATCH_11: Partial<Record<RuleId, Predicate>> = {
  // §24e: the peak's longest long run (by minutes), once it is long enough, carries the fuelling note.
  'INV-PLAN-LONG-SESSION-FUELLING-NOTE': plan => {
    let best: Session | null = null, week = 0
    for (const w of plan.weeks.filter(x => x.phase === 'peak')) for (const { session: s } of daysOf(w)) {
      if (s?.role === 'long_run' && (s.duration_mins ?? 0) > (best?.duration_mins ?? 0)) { best = s; week = w.n }
    }
    if (!best || (best.duration_mins ?? 0) < GENERATION_CONFIG.FUELLING_PRACTICE_MIN_SESSION_MINS) return []
    const fuelled = (best.coach_notes ?? []).some(n => !!n && (n === FUELLING_PRACTICE_NOTE || n.startsWith(ULTRA_FUELLING_PREFIX)))
    return fuelled ? [] : [{ rule_id: 'INV-PLAN-LONG-SESSION-FUELLING-NOTE', week, day: null, detail: vs('peak long session with no fuelling note', best.duration_mins ?? 0, GENERATION_CONFIG.FUELLING_PRACTICE_MIN_SESSION_MINS) }]
  },

  // §40b: terrain that governs effort is declared with its note.
  'INV-PLAN-TERRAIN-EFFORT-NOTE-DECLARED': plan =>
    (GENERATION_CONFIG.TERRAIN_EFFORT_GOVERNS as readonly string[]).includes(plan.meta.terrain ?? '') && !plan.meta.terrain_effort_note
      ? [{ rule_id: 'INV-PLAN-TERRAIN-EFFORT-NOTE-DECLARED', week: PLAN, day: null, detail: 'effort terrain with no note' }] : [],

  // §51: a returning or fresh-return plan carries the returning-runner note.
  'INV-PLAN-RETURNING-RUNNER-NOTE-PRESENT': plan =>
    (plan.meta.returning_runner_allowance_active || plan.meta.fresh_return_active) && !plan.meta.returning_runner_note
      ? [{ rule_id: 'INV-PLAN-RETURNING-RUNNER-NOTE-PRESENT', week: PLAN, day: null, detail: 'returning plan with no note' }] : [],

  // No placeholder or unresolved token reaches the runner: meta prose, week labels and themes, session labels and
  // notes (a coach note is exempt from the token arm only). One finding per text per arm.
  'INV-PLAN-NO-PLACEHOLDER-COPY': plan => {
    const scan: [string, string | undefined][] = []
    const m = plan.meta as unknown as Meta
    for (const k of Object.keys(m)) {
      if (k !== 'coach_intro' && k !== 'plan_intro' && k !== 'notes' && k !== 'race_name' && k !== 'confidence_risks' && !k.endsWith('_note')) continue
      if (typeof m[k] === 'string') { scan.push([`meta.${k}`, m[k] as string]); continue }
      if (Array.isArray(m[k])) (m[k] as unknown[]).forEach((v, i) => { if (typeof v === 'string') scan.push([`meta.${k}[${i}]`, v]) })
    }
    for (const w of plan.weeks) {
      scan.push([`w${w.n}.label`, w.label]); scan.push([`w${w.n}.theme`, w.theme])
      for (const { day, session: s } of daysOf(w)) {
        if (!s) continue
        scan.push([`w${w.n}.${day}.label`, s.label])
        for (const n of s.coach_notes ?? []) scan.push([`w${w.n}.${day}.coach_note`, n])
      }
    }
    const out: Raw[] = []
    for (const [where, text] of scan) {
      if (!text) continue
      if (!where.endsWith('.coach_note') && TOKEN_RE.test(text)) out.push({ rule_id: 'INV-PLAN-NO-PLACEHOLDER-COPY', week: PLAN, day: null, detail: `token in ${where}` })
      const hit = PLACEHOLDERS.find(ph => text.includes(ph))
      if (hit) out.push({ rule_id: 'INV-PLAN-NO-PLACEHOLDER-COPY', week: PLAN, day: null, detail: `placeholder in ${where}` })
    }
    return out
  },

  // §79: a re-entry omission note names its cause, and only a returning runner is told they are coming back.
  'INV-PLAN-REENTRY-NOTE-MATCHES-CAUSE': plan => {
    const note = plan.meta.intensity_reentry_omission_note
    if (!note) return []
    const cause = plan.meta.intensity_reentry_cause
    if (!cause) return [{ rule_id: 'INV-PLAN-REENTRY-NOTE-MATCHES-CAUSE', week: PLAN, day: null, detail: 'note with no cause' }]
    return cause !== 'returning' && /coming back/i.test(note)
      ? [{ rule_id: 'INV-PLAN-REENTRY-NOTE-MATCHES-CAUSE', week: PLAN, day: null, detail: 'coming-back wording for a non-returning cause' }] : []
  },

  // §80 Am. 1: a race's opening-pace note names RACE_OPENING_FRACTION of the race distance, within half a kilometre.
  // 🔴 C1: the session's OWN distance first (that is the delivered race), then the RUNNER's race distance
  // from the request — not `meta.race_distance_km`, the plan's stamp of it.
  'INV-PLAN-RACE-NOTE-SCALES': (plan, ctx) => plan.weeks.flatMap(w => daysOf(w).flatMap(({ session: s }) => {
    if (!s || s.type !== 'race') return []
    const note = (s.coach_notes ?? []).find(n => typeof n === 'string' && /First [\d.]+ km/.test(n))
    if (!note) return []
    const stated = Number(/First ([\d.]+) km/.exec(note)?.[1])
    const km = s.distance_km ?? raceKm(ctx)
    if (!Number.isFinite(stated) || !km) return []
    return Math.abs(stated - km * GENERATION_CONFIG.RACE_OPENING_FRACTION) > 0.5
      ? [{ rule_id: 'INV-PLAN-RACE-NOTE-SCALES' as RuleId, week: w.n, day: null, detail: `opening note says ${stated} km of a ${r2(km)} km race` }] : []
  })),
}
Object.assign(PREDICATES, BATCH_11)

const isDeloadWeek = (w: Week) => w.type === 'deload' || w.badge === 'deload'

const BATCH_12: Partial<Record<RuleId, Predicate>> = {
  // §119: a deload follows at least MIN_LOADING_BLOCK_WEEKS of loading (race weeks do not count as loading).
  'INV-PLAN-MIN-LOADING-BLOCK': plan => {
    const out: Raw[] = []
    let run = 0
    for (const w of plan.weeks.filter(x => x.n >= 1)) {
      if (isDeloadWeek(w)) {
        if (run < GENERATION_CONFIG.MIN_LOADING_BLOCK_WEEKS) out.push({ rule_id: 'INV-PLAN-MIN-LOADING-BLOCK', week: w.n, day: null, detail: `deload after ${run} loading weeks` })
        run = 0
      } else if (w.type !== 'race') run++
    }
    return out
  },

  // §64-family: an ordinary week places at least the runner's declared days (capped at the volume floor).
  'INV-PLAN-WEEK-DELIVERS-DECLARED-DAYS': (plan, { input }) => {
    const declared = Math.min(input.days_available ?? GENERATION_CONFIG.MAX_TRAINING_DAYS_PER_WEEK,
      GENERATION_CONFIG.MAX_TRAINING_DAYS_PER_WEEK, GENERATION_CONFIG.MIN_TRAINING_DAYS_VOLUME_FLOOR)
    return plan.weeks.filter(w => governed(w) && w.type !== 'race' && !isDeloadWeek(w) && w.phase !== 'foundation')
      .filter(w => running(w).length < declared)
      .map(w => ({ rule_id: 'INV-PLAN-WEEK-DELIVERS-DECLARED-DAYS', week: w.n, day: null, detail: `${running(w).length} days placed of ${declared}` }))
  },

  // §9 Amendment 6 (DELOAD-DELIVERED-REDUCTION-01): a build long-run step-back never sits in the week before a deload,
  // where it makes two cut weeks in a row and the deload then outgrows the week before it. Read structurally: the long
  // run is at least half §9's cut shorter than the week before. ⚠️ The week AFTER a deload is the engine's rule only:
  // there a capped return from the deload (1,406 cohort weeks) reads exactly like a step-back.
  'INV-PLAN-STEPBACK-NOT-BESIDE-DELOAD': plan => {
    const halfCut = GENERATION_CONFIG.LONG_RUN_STEPBACK_PCT / 100 / 2   // §9 Am. 6: a step-back is at least half §9's cut
    const e = easyMinPerKm(plan)
    const ws = plan.weeks.filter(x => x.n >= 1)
    const lr = (w: Week): number | null => {
      const s = Object.values((w.sessions ?? {}) as Record<string, Session | undefined>).find(x => !!x && isLongRun(x))
      return s ? sessionKmSelfPaced(s, e) : null
    }
    const out: Raw[] = []
    for (let i = 1; i + 1 < ws.length; i++) {
      const w = ws[i], before = ws[i - 1]
      if (w.phase !== 'build' || isDeloadWeek(w) || isDeloadWeek(before) || !isDeloadWeek(ws[i + 1])) continue
      const now = lr(w), was = lr(before)
      if (now == null || was == null || now > was * (1 - halfCut)) continue
      out.push({ rule_id: 'INV-PLAN-STEPBACK-NOT-BESIDE-DELOAD' as RuleId, week: w.n, day: null,
        detail: `long run steps back ${was.toFixed(1)} → ${now.toFixed(1)} km in the week before a deload` })
    }
    return out
  },

  // §3: a recovery week (not following another) is a REDUCTION, so carrying the same volume as the week before is a breach, not a pass
  // (COACH-READ-1027-FOLLOWUPS-01 claim 1, exempt defect against §3's text: the strict `>` let an equal week through).
  // ⚠️ READ AT FULL PRECISION, NOT `weekly_km`: that field is always a whole number, so `>=` on it called 512 of 1,125
  // "equal" cohort deloads a breach that do reduce (15.4 → 14.6 shows as 15 = 15), and `>` on it passed deloads that
  // grow (15.0 → 15.4, shown 15 = 15). Summed as the taper-depth check sums: strength and rest excluded.
  'INV-PLAN-DELOAD-IS-A-REDUCTION': plan => {
    // A session that cannot be priced makes the week unjudgeable (null), never 0 km (SESSION-KM-01).
    const e = easyMinPerKm(plan)
    const km = (w: Week): number | null => {
      let t = 0
      for (const s of Object.values((w.sessions ?? {}) as Record<string, Session | undefined>)) {
        if (!s || s.type === 'strength' || s.type === 'rest') continue
        const k = sessionKmSelfPaced(s, e); if (k == null) return null; t += k
      }
      return t
    }
    const tol = 0.05
    return plan.weeks.slice(1).flatMap((w, k) => {
      const prev = plan.weeks[k]
      if (!isDeloadWeek(w) || isDeloadWeek(prev)) return []
      const now = km(w), before = km(prev)
      if (now == null || before == null) return []
      return now >= before - tol
        ? [{ rule_id: 'INV-PLAN-DELOAD-IS-A-REDUCTION' as RuleId, week: w.n, day: null, detail: vs('deload not below the week before', now, before) }] : []
    })
  },

  // §3 Am. 3 (DELOAD-LR-CUT-YIELD-01): a recovery week (not following another) is cut as hard as its long run was,
  // between RECOVERY_WEEK_MAX_VOLUME_PCT and §3's fraction, while an easy run still has room: half a step above the easy
  // floor, and no session pushed past §52's share by the trim. Re-derived from config and the plan, never the producer.
  'INV-PLAN-DELOAD-EASY-YIELDS': (plan, { input, profile }) => {
    const step = GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM, e = easyMinPerKm(plan)
    const floor = floors(input.longest_recent_run_km).easy, share = GENERATION_CONFIG.LONG_RUN_MAX_PCT_OF_WEEKLY / 100
    const most = (hasVolumeCappedInjuryHistory(profile.injuries?.value ?? []) ? GENERATION_CONFIG.INJURY_RECOVERY_WEEK_VOLUME_PCT : GENERATION_CONFIG.RECOVERY_WEEK_VOLUME_PCT) / 100
    const sizes = (w: Week) => running(w).filter(x => x.session.type !== 'race').map(x => ({ s: x.session, km: sessionKmSelfPaced(x.session, e) }))
    return plan.weeks.slice(1).flatMap((w, k) => {
      const prev = plan.weeks[k]
      if (w.n < 1 || prev.n < 1 || prev.type === 'race' || !isDeloadWeek(w) || isDeloadWeek(prev)) return []
      const a = sizes(prev), b = sizes(w)
      if ([...a, ...b].some(x => x.km == null)) return []   // an unpriceable session makes the week unjudgeable
      const before = a.reduce((t, x) => t + x.km!, 0), now = b.reduce((t, x) => t + x.km!, 0)
      // The long run's cut, in km or in minutes, whichever is kinder: one week can be set in each.
      const la = a.find(x => isLongRun(x.s)), lb = b.find(x => isLongRun(x.s))
      const cut = la?.km && lb?.km ? Math.max(lb.km / la.km, (lb.s.duration_mins ?? 0) / (la.s.duration_mins || Infinity)) : most
      // Two steps: one is where the producer stops, one covers runs set in whole minutes.
      if (now - 2 * step <= before * Math.max(most, Math.min(GENERATION_CONFIG.RECOVERY_WEEK_MAX_VOLUME_PCT / 100, cut))) return []
      // One step of slack on the share too: the week's stored total is rounded to the whole km and the producer reads it.
      const room = b.some(x => x.s.type === 'easy' && !isLongRun(x.s) && x.km! - step >= floor + 0.05)
        && Math.max(...b.map(x => x.km!)) <= (now - 2 * step) * share
      return room ? [{ rule_id: 'INV-PLAN-DELOAD-EASY-YIELDS' as RuleId, week: w.n, day: null, detail: vs('recovery week held up by easy runs with room', now, before) }] : []
    })
  },

  // §95: no deload in the second week of the build phase.
  'INV-PLAN-DELOAD-PHASE-POSITION': plan => {
    const first = new Map<string, number>()
    for (const w of plan.weeks) { const ph = w.phase ?? 'base'; if (w.n >= 1 && !first.has(ph)) first.set(ph, w.n) }
    return plan.weeks.filter(w => w.n >= 1 && isDeloadWeek(w) && (w.phase ?? 'base') === 'build' && first.get('build') != null
      && w.n - first.get('build')! + 1 === 2)
      .map(w => ({ rule_id: 'INV-PLAN-DELOAD-PHASE-POSITION', week: w.n, day: null, detail: 'deload in build week 2' }))
  },

  // §7: the week's two largest sessions sit at least the configured gap apart.
  //
  // 🔴 ADR027-B3-STRICT-01 / sitting B3 — TWO DEFECTS, BOTH RULED. `validatePlan` ranked by
  // `distance_km ?? duration_mins ?? 0`, so **a 10 km run (10) ranked below a 40-minute easy run
  // (40)**: km and minutes compared as if they were the same quantity, which makes "the two
  // largest" the two with the biggest NUMBER, not the biggest session. And it skipped only
  // `w.type === 'deload'`, so a badge-only deload — one the engine marks without setting `type` —
  // was ranked as an ordinary week, where every other deload rule here already uses
  // `isDeloadWeek`. The board: *"Rank by kilometre-equivalent at the easy pace; treat a badge-only
  // deload as a deload, like every other deload rule."*
  //
  // ⚠️ THE RULE'S VALUE STAYS UNSETTLED and this does not touch it (prior disagreement, recorded
  // in the sitting). `MIN_HOURS_BETWEEN_LARGEST_SESSIONS` is unchanged; only which two sessions
  // the rule is looking at changes.
  //
  // ⚠️ `sessionKmSelfPaced` FIRST, the plan's easy pace second. The owner's own header says the
  // session's band is the better conversion — a long run with a race-pace segment is not run at
  // easy pace — and the ruling's "at the easy pace" is about converting minutes to km at all, not
  // about preferring a plan-level number to a session-level one.
  //
  // ⚠️ AND I OVER-REACHED HERE FIRST, WHICH THE REGISTER'S CONTAINMENT ARM CAUGHT. My first cut
  // skipped the whole week when any session could not be priced — "unverified, never 0", which is
  // the board's language for **B5 and B9** and is NOT what it ruled for B3. Applied here it
  // silently dropped real findings (one `strip pace_target` mutation lost a week outright). A
  // ruling's reasoning does not travel to a rule it was not written for: an unpriceable session
  // keeps its raw number here, exactly as before, so this fix changes the RANKING and nothing else.
  'INV-PLAN-LARGEST-SESSIONS-SPACED': plan => {
    const min = Math.ceil(GENERATION_CONFIG.MIN_HOURS_BETWEEN_LARGEST_SESSIONS / 24)
    const easy = easyMinPerKm(plan)
    const size = (s: Session): number =>
      s.type === 'race' ? 0
        : (sessionKmSelfPaced(s) ?? sessionKm(s, easy) ?? s.distance_km ?? s.duration_mins ?? 0)
    return plan.weeks.filter(w => w.n > 0 && !isDeloadWeek(w)).flatMap(w => {
      const placed = daysOf(w).filter(x => !!x.session && size(x.session!) > 0)
        .map(x => ({ day: x.day, size: size(x.session!) })).sort((a, b) => b.size - a.size)
      if (placed.length < 2) return []
      const ia = DAYS.indexOf(placed[0].day), ib = DAYS.indexOf(placed[1].day)
      if (ia < 0 || ib < 0) return []
      const gap = Math.min(Math.abs(ia - ib), 7 - Math.abs(ia - ib))
      return gap < min ? [{ rule_id: 'INV-PLAN-LARGEST-SESSIONS-SPACED' as RuleId, week: w.n, day: null, detail: `largest sessions ${gap} day(s) apart` }] : []
    })
  },

  // §23: the longest long run is not in base while later phases run shorter.
  //
  // 🔴 ADR027-B3-STRICT-01 / sitting B5 — TWO DEFECTS IN HOW THE LONGEST WAS FOUND, both ruled:
  // `longKm` takes `.find(isLongRun)`, so **only the FIRST long run in a week is considered** and
  // a week carrying two has its second ignored; and it reads `sessionKmSelfPaced(s) ?? 0`, so an
  // unpriceable long run is scored as **covering no ground**, which can only ever make base look
  // shorter and the rule look satisfied. The board: *"Every long run; an unpriceable one is
  // unverified, never 0."*
  //
  // ⚠️ A DEDICATED HELPER, NOT A CHANGE TO `longKm`, AND THAT IS A SCOPE DECISION. `longKm` has
  // one other consumer, `INV-PLAN-TAPER-LR-NOT-ABOVE-PEAK`, which has the **identical** shape and
  // which the sitting did not rule. Fixing it here would be changing a rule no board ruled on, so
  // the twin is left intact and named instead — visible for the next sitting rather than silently
  // altered or silently forgotten.
  'INV-PLAN-LONGEST-RUN-NOT-IN-BASE': plan => {
    const scored = plan.weeks.filter(w => w.n > 0 && w.type !== 'race' && w.type !== 'deload')
    // Every long run in the week, priced by its own band. `null` means unpriceable.
    const longsOf = (w: Week): (number | null)[] =>
      Object.values((w.sessions ?? {}) as Record<string, Session | undefined>)
        .filter((x): x is Session => !!x && isLongRun(x))
        .map(s => sessionKmSelfPaced(s))
    // 🔴 "UNVERIFIED, NEVER 0" APPLIES ONLY WHERE IT CAN CHANGE THE ANSWER, and my first cut got
    // this wrong twice over. It declined whenever ANY long run anywhere was unpriceable, which
    // LOSES true findings: an unpriceable run in BASE can only lower our estimate of base, and the
    // claim is "base is longer than later", so a lower base makes the rule fire less — conservative
    // and safe. It is an unpriceable run in a LATER phase that is dangerous: `later` is an upper
    // bound we are asserting base exceeds, and `?? 0` would read "we cannot price it" as "it was
    // nothing", which is the only direction that invents a violation.
    //
    // ⚠️ AND MY FIRST TEST FOR THIS WAS HOLLOW — the mutation back to `?? 0` landed (verified) and
    // stayed green, because `Math.max` plus the `later > 0` guard absorb a zero. A case only
    // distinguishes them when the later phase ALSO holds a priceable long run, so `later > 0`
    // holds and the unpriceable one is the difference.
    const laterPhases = ['build', 'peak', 'taper']
    if (scored.some(w => laterPhases.includes(w.phase ?? '') && longsOf(w).some(v => v == null))) return []
    const top = (ph: string) => Math.max(0, ...scored.filter(w => w.phase === ph).flatMap(w => longsOf(w).filter((v): v is number => v != null)))
    const base = top('base'), later = Math.max(top('build'), top('peak'), top('taper'))
    if (!(base > 0 && later > 0 && base > later)) return []
    return [{ rule_id: 'INV-PLAN-LONGEST-RUN-NOT-IN-BASE', week: scored.find(w => w.phase === 'base' && longsOf(w).includes(base))?.n ?? PLAN, day: null, detail: 'longest long run is in base' }]
  },
}
Object.assign(PREDICATES, BATCH_12)

/** §90: an injury on the profile that the delivered-volume caps apply to, through the owner (a copied injury
 *  predicate drifted from its owner for nine days once, INJURY-GUARD-PREDICATE-01). */
const deliveredCapInjury = (profile: RunnerProfile) => hasDeliveredCapInjury(profile.injuries?.value ?? [])

const BATCH_13: Partial<Record<RuleId, Predicate>> = {
  // §2: for a delivered-cap injury, the week after a deload never exceeds the week before the deload.
  'INV-PLAN-BOUNCEBACK-BOUNDED': (plan, { profile }) => {
    if (!deliveredCapInjury(profile)) return []
    const out: Raw[] = []
    for (let i = 2; i < plan.weeks.length; i++) {
      const bounce = plan.weeks[i], dl = plan.weeks[i - 1], pre = plan.weeks[i - 2]
      if (!isDeloadWeek(dl) || isDeloadWeek(bounce) || isDeloadWeek(pre) || bounce.phase === 'taper') continue
      if (bounce.weekly_km > pre.weekly_km + 0.01) out.push({ rule_id: 'INV-PLAN-BOUNCEBACK-BOUNDED', week: bounce.n, day: null, detail: vs('bounce-back above the pre-deload week', bounce.weekly_km, pre.weekly_km) })
    }
    return out
  },

  // §2 Am. 4 (DELOAD-SECOND-STEP-01): every runner. In the first DELOAD_RETURN_CAPPED_WEEKS loading weeks after a
  // deload, the delivered week is no higher than the best loading week before it (first week back) or 10% above the
  // larger of that best and the week before (second). Slack: one rounding step for the producer's trim, plus 1 km
  // because both sides are `weekly_km`, stored rounded to the whole km.
  // Judged only where the week still holds a km-anchored easy run above the easy floor, i.e. where the producer had
  // something to trim: a week held up by its floor, its long run or its quality session, or whose easy runs are set in
  // minutes (outside the ruling's measured scope), is not this rule's. The injury-only first-week check above
  // (`INV-PLAN-BOUNCEBACK-BOUNDED`) is stricter for its cohort and stays as it is. Re-derived from config and the plan.
  'INV-PLAN-DELOAD-RETURN-RAMP': (plan, ctx) => {
    const { input } = ctx
    const out: Raw[] = []
    // Not for an injury history (§2 Am. 3 and ADR-022 govern that return), and never past §52's share line.
    if (injuriesOf(ctx).length > 0) return out
    const share = GENERATION_CONFIG.LONG_RUN_MAX_PCT_OF_WEEKLY / 100
    const atShareLine = (w: Week) => Math.max(0, ...running(w).map(({ session: x }) => sessionKmSelfPaced(x) ?? 0))
      > (w.weekly_km - GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM) * share
    const minEasy = floors(input.longest_recent_run_km).easy
    const trimmable = (w: Week) => daysOf(w).some(({ session: x }) => !!x && x.type === 'easy' && !isLongRun(x)
      && x.distance_km != null && x.distance_km - GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM >= minEasy - 1e-9)
    const WHOLE_KM_ROUNDING = 1   // `weekly_km` is stored as a whole number: a fact of the field, not a coaching choice
    const slack = GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM + WHOLE_KM_ROUNDING
    const grow = 1 + GENERATION_CONFIG.MAX_WEEKLY_VOLUME_INCREASE_PCT / 100
    const weeks = plan.weeks
    const capped = GENERATION_CONFIG.DELOAD_RETURN_CAPPED_WEEKS
    const isStepBack = (w: Week) => w.peak_stepback === true || daysOf(w).some(({ session: x }) => !!x && isLongRun(x)
      && (x.coach_notes ?? []).some(n => n?.includes('Step-back week. Easy aerobic')))
    // The producer's two limits, re-read from the delivered plan. A week followed by a deload is not trimmed (§3: the
    // deload keeps its cut). And no trim leaves a cliff: the window's last week, which is never trimmed (the first
    // uncapped week, or the week before a deload), sets a floor of `last / 1.1^distance` under each capped week. The
    // producer may keep a steeper rise the window already had, which this does not re-derive, so it is held to 10%.
    let floorByWeek = new Map<number, number>()
    let prev: number | null = null, best = 0, since = Infinity
    for (let i = 0; i < weeks.length; i++) {
      const w = weeks[i]
      if (w.n < 1) continue
      if (w.type === 'race' || w.phase === 'taper') break
      if (isDeloadWeek(w)) { since = 0; continue }
      since++
      if (since === 1) {
        floorByWeek = new Map()
        const span: Week[] = []
        for (let k = i; k < weeks.length && span.length < capped + 1; k++) {
          const x = weeks[k]
          if (isDeloadWeek(x) || x.type === 'race' || x.phase === 'taper' || isStepBack(x)) break
          if (span.length && x.n !== span[span.length - 1].n + 1) break
          span.push(x)
        }
        const after = weeks[i + span.length]
        const anchored = span.length === capped + 1 || (!!after && isDeloadWeek(after) && after.n === span[span.length - 1]?.n + 1)
        if (span.length >= 2 && anchored)
          for (let k = 0; k < span.length - 1; k++) floorByWeek.set(span[k].n, span[span.length - 1].weekly_km / Math.pow(grow, span.length - 1 - k))
      }
      const next = weeks[i + 1]
      const beforeDeload = !!next && next.n === w.n + 1 && isDeloadWeek(next) && !isStepBack(w)
      if (prev != null && since <= capped && !beforeDeload) {
        const allowed = Math.max(since === 1 ? Math.max(prev, best) : Math.max(prev, best) * grow, floorByWeek.get(w.n) ?? 0)
        if (w.weekly_km > allowed + slack && trimmable(w) && !atShareLine(w))
          out.push({ rule_id: 'INV-PLAN-DELOAD-RETURN-RAMP', week: w.n, day: null,
            detail: vs(since === 1 ? 'first week back above the best week' : 'second week back more than 10% above the best week', w.weekly_km, +allowed.toFixed(1)) })
      }
      prev = w.weekly_km
      best = Math.max(best, w.weekly_km)
    }
    return out
  },

  // §90 Am. 4: for a delivered-cap injury, the non-long volume rises at most the injury cap week on week (plus what
  // rounding those runs can move, `roundingAllowanceKm`, and an absolute floor), deloads and taper aside.
  'INV-PLAN-INJURY-CAP-DELIVERED': (plan, { profile }) => {
    if (!deliveredCapInjury(profile)) return []
    // Summed from the sessions: `weekly_km` is a whole km, and its rounding is not in the allowance (code review).
    // A hard session set in minutes has its warm-up and jogs priced at the week's easy pace, not its work pace.
    const nonLong = (w: Week) => {
      const ss = running(w).map(x => x.session), e = weekEasyMinPerKm(ss)
      return ss.filter(s => !isLongRun(s)).map(s => sessionKmSelfPaced(s, e) ?? 0).filter(km => km > 0)
    }
    const km = (w: Week) => nonLong(w).reduce((t, x) => t + x, 0)
    const out: Raw[] = []
    for (let i = 1; i < plan.weeks.length; i++) {
      const w = plan.weeks[i], prev = plan.weeks[i - 1]
      if (isDeloadWeek(w) || isDeloadWeek(prev) || w.phase === 'taper') continue
      const now = km(w), before = km(prev)
      if (before <= 0 || now <= before) continue
      const pct = ((now - before) / before) * 100
      const allowedKm = before * GENERATION_CONFIG.INJURY_WEEKLY_INCREASE_CAP_PCT / 100 + roundingAllowanceKm(nonLong(w).length, nonLong(prev).length)
      if (now - before > allowedKm && now - before > GENERATION_CONFIG.DELIVERED_ABSOLUTE_FLOOR_KM)
        out.push({ rule_id: 'INV-PLAN-INJURY-CAP-DELIVERED', week: w.n, day: null, detail: `non-long volume +${pct.toFixed(0)}%`,
          ramp: { rise_pct: pct, cap_pct: GENERATION_CONFIG.INJURY_WEEKLY_INCREASE_CAP_PCT, scope: 'non_long' } })
    }
    return out
  },

  // §79: in a re-entry's first quality weeks (its budget), no VO2 catalogue row.
  'INV-PLAN-RETURNING-INTENSITY-REENTRY': plan => {
    if (!plan.meta.intensity_reentry_active) return []
    const budget = plan.meta.intensity_reentry_weeks ?? 0
    const weeks = new Set<number>()
    for (const w of plan.weeks) {
      if (w.n < 1 || weeks.size >= budget) continue
      if (daysOf(w).some(x => x.session?.type === 'quality')) weeks.add(w.n)
    }
    return plan.weeks.filter(w => governed(w) && weeks.has(w.n)).flatMap(w => running(w)
      .filter(x => x.session.catalogue_id && V1_SESSION_CATALOGUE.find(r => r.id === x.session.catalogue_id)?.category === 'vo2max')
      .map(x => ({ rule_id: 'INV-PLAN-RETURNING-INTENSITY-REENTRY' as RuleId, week: w.n, day: x.day, detail: 'VO2 session inside the re-entry window' })))
  },
}
Object.assign(PREDICATES, BATCH_13)

const TAPER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 }

const BATCH_14: Partial<Record<RuleId, Predicate>> = {
  // A coach note that names the taper's length names the real one.
  'INV-PLAN-TAPER-COPY-MATCHES-DURATION': plan => {
    const actual = plan.weeks.filter(w => w.phase === 'taper').length
    if (!actual) return []
    return plan.weeks.flatMap(w => daysOf(w).flatMap(({ day, session: s }) => {
      const m = /\b(one|two|three|four|five|\d+)[\s-]week taper\b/i.exec((s?.coach_notes ?? []).filter(Boolean).join(' '))
      if (!m) return []
      const stated = TAPER_WORDS[m[1].toLowerCase()] ?? Number(m[1])
      return Number.isFinite(stated) && stated !== actual
        ? [{ rule_id: 'INV-PLAN-TAPER-COPY-MATCHES-DURATION' as RuleId, week: w.n, day, detail: `note says ${stated}-week taper, plan has ${actual}` }] : []
    }))
  },

  // A goal below the easy ceiling is declared with its note.
  'INV-PLAN-GOAL-BELOW-EASY-DECLARED': plan => {
    const m = plan.meta as { goal_below_easy_ceiling?: boolean; goal_below_easy_ceiling_note?: string }
    return m.goal_below_easy_ceiling === true && !m.goal_below_easy_ceiling_note
      ? [{ rule_id: 'INV-PLAN-GOAL-BELOW-EASY-DECLARED', week: PLAN, day: null, detail: 'goal below easy, no note' }] : []
  },

  // §81: the worst undeclared structured weekday session over the cap (plus the maintenance allowance) is named,
  // once per plan.
  'INV-PLAN-STRUCTURED-OVERRUN-DECLARED': (plan, { input }) => {
    if (!input.max_weekday_mins && !input.day_budgets) return []
    const cap = (d: string) => input.day_budgets?.[d as 'mon'] ?? input.max_weekday_mins
    const limit = (d: string) => { const c = cap(d); return c != null ? c * (1 + GENERATION_CONFIG.LONG_RUN_WEEKDAY_OVERRUN_MAINTENANCE_PCT / 100) : Infinity }
    let worst = 0, week = 0
    for (const w of plan.weeks) {
      if (w.type === 'race') continue
      for (const { day, session: s } of daysOf(w)) {
        if (!s || day === 'sat' || day === 'sun' || isLongRun(s) || !isStructuredSession(s)) continue
        const mins = s.duration_mins ?? 0
        if (mins > limit(day) && !s.weekday_overrun_note && mins > worst) { worst = mins; week = w.n }
      }
    }
    return worst > 0 ? [{ rule_id: 'INV-PLAN-STRUCTURED-OVERRUN-DECLARED', week, day: null, detail: `${worst} min structured session over its weekday` }] : []
  },

  // §81: an unstructured weekday run over its budget carries the overrun note, and one within it does not.
  'INV-PLAN-WEEKDAY-OVERRUN-DECLARED': (plan, { input }) => plan.weeks.filter(w => w.type !== 'race' && w.badge !== 'race').flatMap(w =>
    (['mon', 'tue', 'wed', 'thu', 'fri'] as const).flatMap(d => {
      const s = (w.sessions as Record<string, Session | undefined> | undefined)?.[d]
      const c = weekdayCap(input, d)
      if (!s || c == null || !s.duration_mins || s.type === 'strength' || s.type === 'rest' || s.type === 'race') return []
      const over = s.duration_mins > c
      if (over === !!s.weekday_overrun_note) return []
      if (over && isStructuredSession(s) && !isLongRun(s)) return []
      return [{ rule_id: 'INV-PLAN-WEEKDAY-OVERRUN-DECLARED' as RuleId, week: w.n, day: d, detail: vs(over ? 'over budget, no note' : 'note on a run within budget', s.duration_mins, c) }]
    })),
}
Object.assign(PREDICATES, BATCH_14)

const BATCH_15: Partial<Record<RuleId, Predicate>> = {
  // §10 Am.: a benchmark with no date is declared, never discounted for age.
  'INV-PLAN-VDOT-DISCOUNT-DATELESS': (plan, { input }) =>
    input.benchmark && !input.benchmark.benchmark_date && typeof plan.meta.vdot_discount_applied_pct === 'number'
      ? [{ rule_id: 'INV-PLAN-VDOT-DISCOUNT-DATELESS', week: PLAN, day: null, detail: 'dateless benchmark discounted' }] : [],

  // §44 Am. 2: a withheld half-marathon goal anchor makes the plan read demanding or harder, with its note.
  'INV-PLAN-GOAL-PAST-CV-DECLARED': plan => {
    if (plan.meta.hm_goal_anchor_withheld !== true) return []
    const band = plan.meta.difficulty_band, note = plan.meta.difficulty_note
    if (band === 'comfortable' || !band) return [{ rule_id: 'INV-PLAN-GOAL-PAST-CV-DECLARED', week: PLAN, day: null, detail: 'withheld anchor reads comfortable' }]
    return typeof note !== 'string' || !note.length ? [{ rule_id: 'INV-PLAN-GOAL-PAST-CV-DECLARED', week: PLAN, day: null, detail: 'withheld anchor with no note' }] : []
  },

  // §121: a race week never carries more volume than the peak (beyond a kilometre).
  'INV-PLAN-RACE-NOT-VOLUME': plan => {
    const peaks = plan.weeks.filter(w => w.phase === 'peak' && w.type !== 'deload').map(w => w.weekly_km ?? 0)
    const races = plan.weeks.filter(w => daysOf(w).some(x => x.session?.type === 'race'))
    if (!peaks.length || !races.length) return []
    const max = Math.max(...peaks)
    return races.filter(w => (w.weekly_km ?? 0) > max + 1).map(w => ({ rule_id: 'INV-PLAN-RACE-NOT-VOLUME', week: w.n, day: null, detail: vs('race week above the peak', w.weekly_km ?? 0, max) }))
  },

  // §42: the applied VDOT discount sits on the staleness ladder, and a dateless benchmark gets only the base rung.
  'INV-PLAN-VDOT-STALENESS-LADDER': (plan, { input }) => {
    const d = plan.meta.vdot_discount_applied_pct
    if (d == null) return []
    const base = GENERATION_CONFIG.VDOT_CONSERVATIVE_DISCOUNT_PCT, step = GENERATION_CONFIG.VDOT_STALENESS_PER_4WK_PCT
    // Guarded (code review): a zero or negative step would loop forever, and a hang cannot be caught as unverified.
    if (!(step > 0)) throw new Error('VDOT_STALENESS_PER_4WK_PCT must be positive')
    const rungs: number[] = []
    for (let k = 0, x = base; x <= GENERATION_CONFIG.VDOT_STALENESS_MAX_DISCOUNT_PCT + 1e-9; k++, x = base + k * step) rungs.push(Math.round(x * 1e6) / 1e6)
    const out: Raw[] = []
    if (!rungs.some(r => Math.abs(r - d) < 1e-6)) out.push({ rule_id: 'INV-PLAN-VDOT-STALENESS-LADDER', week: PLAN, day: null, detail: `off the ladder: discount ${d}` })
    if (!input.benchmark?.benchmark_date && Math.abs(d - base) > 1e-6) out.push({ rule_id: 'INV-PLAN-VDOT-STALENESS-LADDER', week: PLAN, day: null, detail: 'dateless benchmark off the base rung' })
    return out
  },

  // §17 (STATIC: reads rule data, not the plan): every focus category of the distance's signature is reachable
  // outside base in the catalogue.
  'INV-PLAN-PHASE-FOCUS-REACHABLE': (_plan, { input }) => {
    const key = raceDistanceKey(input.race_distance_km)
    const sig = PLAN_SIGNATURES[key as keyof typeof PLAN_SIGNATURES] as { quality_categories_focus?: readonly string[] } | undefined
    return (sig?.quality_categories_focus ?? []).filter(focus => !V1_SESSION_CATALOGUE.some(r => r.category === focus
      && (r.distance_eligibility as readonly string[]).includes(key) && r.phase_eligibility.some(p => p !== 'base')))
      .map(focus => ({ rule_id: 'INV-PLAN-PHASE-FOCUS-REACHABLE', week: PLAN, day: null, detail: `${focus} unreachable` }))
  },
}
Object.assign(PREDICATES, BATCH_15)

type Step = Record<string, unknown>
const workSteps = (s: Session | undefined): Step[] => {
  const ds = (s as { derived_set?: { blocks?: Array<{ steps?: Step[] }> } } | null | undefined)?.derived_set
  return (ds?.blocks ?? []).flatMap(b => b.steps ?? []).filter(st => st.role === 'work')
}

const BATCH_16: Partial<Record<RuleId, Predicate>> = {
  // §19: every quality session tells the runner how hard, by a pace or an RPE.
  'INV-PLAN-EFFORT-OR-PACE': plan => plan.weeks.flatMap(w => daysOf(w).filter(({ session: s }) => !!s && isQualitySession(s)
    && !(typeof s.pace_target === 'string' && s.pace_target.trim().length > 0) && !(typeof s.rpe_target === 'number' && s.rpe_target > 0))
    .map(x => ({ rule_id: 'INV-PLAN-EFFORT-OR-PACE' as RuleId, week: w.n, day: x.day, detail: 'quality with no pace and no effort' }))),

  // §19: a derived WORK step authored against a pace anchor carries a resolved pace. One finding per step.
  'INV-PLAN-DERIVED-SET-PACED': plan => plan.weeks.flatMap(w => daysOf(w).flatMap(({ session: s }) =>
    workSteps(s).filter(st => st.pace_mode !== undefined && st.pace == null)
      .map(() => ({ rule_id: 'INV-PLAN-DERIVED-SET-PACED' as RuleId, week: w.n, day: null, detail: 'anchored work step with no pace' })))),

  // §8: a zone-described work step with no pace anchor shows its transition (an arrow), unless it is unpaced.
  'INV-PLAN-PROGRESSION-TRANSITION-PACED': plan => plan.weeks.flatMap(w => daysOf(w).flatMap(({ session: s }) =>
    workSteps(s).filter(st => st.pace_mode === undefined && typeof st.zone === 'string' && st.zone !== ''
      && !(typeof st.pace === 'string' && st.pace.includes('\u2192')) && st.pace != null)
      .map(() => ({ rule_id: 'INV-PLAN-PROGRESSION-TRANSITION-PACED' as RuleId, week: w.n, day: null, detail: 'progression step with a flat pace' })))),

  // §12: an easy run (not the long run) never names a zone above 2.
  'INV-PLAN-EASY-RUN-ZONE-CAP': plan => plan.weeks.flatMap(w => daysOf(w).filter(({ session: s }) => !!s && s.type === 'easy' && !!s.zone
    && !isLongRun(s) && /\b[3-5]\b/.test(String(s.zone)) && !/^Z?2\b/.test(String(s.zone)))
    .map(x => ({ rule_id: 'INV-PLAN-EASY-RUN-ZONE-CAP' as RuleId, week: w.n, day: x.day, detail: `easy run at ${x.session!.zone}` }))),
}
Object.assign(PREDICATES, BATCH_16)

const BATCH_17: Partial<Record<RuleId, Predicate>> = {
  // §66 Am. 1: every long run has an axis: a positive, finite distance or duration.
  'INV-PLAN-LONG-RUN-HAS-AN-AXIS': plan => plan.weeks.flatMap(w => daysOf(w).filter(({ session: s }) => !!s && isLongRun(s)
    && !(s.distance_km != null && Number.isFinite(s.distance_km) && s.distance_km > 0)
    && !(s.duration_mins != null && Number.isFinite(s.duration_mins) && s.duration_mins > 0))
    .map(() => ({ rule_id: 'INV-PLAN-LONG-RUN-HAS-AN-AXIS' as RuleId, week: w.n, day: null, detail: 'long run with no distance or duration' }))),

  // §25 Am. 1: a race-pace long run's "Final N% at" note sits inside the ratified band.
  // ENRICH-LR-SEGMENT-NOTE-01: a session carrying a catalogue row (the 5K/10K segmented run carries none, and states its
  // segments in a different shape) whose note is MISSING fires too. It returned [] on absence, so a long run
  // the enricher had stripped of its only race-pace instruction passed, and the per-session revert never saw it.
  // The violation names its day so that revert can restore that session's copy and leave the week's voice alone.
  'INV-PLAN-LR-RACE-SEGMENT-PCT': plan => plan.weeks.flatMap(w => daysOf(w).flatMap(({ day, session: s }) => {
    if (!s || !isLongRun(s) || !s.lr_segment_pace) return []
    const note = (s.coach_notes ?? []).find(n => typeof n === 'string' && /^Final \d+% at /.test(n))
    if (!note) {
      return s.catalogue_id
        ? [{ rule_id: 'INV-PLAN-LR-RACE-SEGMENT-PCT' as RuleId, week: w.n, day, detail: 'race-pace segment note missing' }] : []
    }
    const pct = Number(/^Final (\d+)%/.exec(note)?.[1])
    if (!Number.isFinite(pct)) return []
    return pct < GENERATION_CONFIG.LR_RACE_SEGMENT_PCT_MIN || pct > GENERATION_CONFIG.LR_RACE_SEGMENT_PCT_MAX
      ? [{ rule_id: 'INV-PLAN-LR-RACE-SEGMENT-PCT' as RuleId, week: w.n, day, detail: `final ${pct}% at race pace` }] : []
  })),

  // §1: an ordinary build or peak week for an intermediate or experienced runner (who does not avoid hard sessions
  // and has no Achilles history) carries quality when an eligible weekday is free, unless intentionally downgraded.
  // 🔴 ADR027-B3-STRICT-01 / sitting B11 — THE ACHILLES TEST GOES THROUGH THE INJURY-CHIP OWNER.
  // `validatePlan` matched `i.toLowerCase().includes('achilles')` against free text, so the gate
  // that keeps quality away from an Achilles history turned on how the chip happened to be
  // spelled: `hasInjuryKeyword` normalises underscores and whitespace and matches both ways round,
  // which is why it exists (`INJURY-GUARD-PREDICATE-01` — a copied injury predicate drifted from
  // its owner for nine days). A substring test on a runner's injury list is the same class as a
  // label test on a session.
  //
  // ✅ AND THE LEVEL IS THE RUNNER'S NOW (C1): `plan.meta.fitness_intensity_level ?? fitness_level`
  // was the plan's description of its own runner. `levels.intensity` is the same value for a plan
  // whose label agrees with the runner, so this diverges exactly where the plan is inconsistent.
  'INV-PLAN-QUALITY-EXPECTED': (plan, ctx) => {
    const { input } = ctx
    const level = levelIntensity(ctx)
    const achilles = hasInjuryKeyword(input.injury_history, 'achilles')
    if (!(level === 'intermediate' || level === 'experienced') || input.hard_session_relationship === 'avoid' || achilles) return []
    const blocked = normaliseDays(input.days_cannot_train)
    if (!(['wed', 'thu', 'tue', 'mon', 'fri'] as const).some(d => !blocked.has(d))) return []
    return plan.weeks.filter(w => governed(w) && w.type !== 'race' && w.phase && w.phase !== 'base' && w.phase !== 'foundation'
      && w.type !== 'deload' && !w.quality_downgraded && !running(w).some(x => x.session.type === 'quality'))
      .map(w => ({ rule_id: 'INV-PLAN-QUALITY-EXPECTED' as RuleId, week: w.n, day: null, detail: 'no quality in a build or peak week' }))
  },
}
Object.assign(PREDICATES, BATCH_17)

const BATCH_18: Partial<Record<RuleId, Predicate>> = {
  // §117 Am. 2: a finish-goal run-walk plan's peak main-week LONG RUN reaches the floor.
  // ✅ B14 (Coaching Board 2026-11-22, reading confirmed 2026-11-27) — this used to read the largest
  // SESSION of any kind, and these two lines said so while the code three lines down no longer did.
  // A comment that contradicts the data beside it is the shape this wave keeps paying for.
  'INV-PLAN-RUNWALK-ADEQUATE': plan => {
    if (!plan.meta.finish_goal_run_walk) return []
    // 🔴 B14 — the peak LONG RUN, not the largest session of any kind. The port was faithful and
    // honest about it (`peak session` in its own detail string); the old checker's variable was
    // called `peakLr` and read everything. §117 Am. 2's subject is the long run.
    let peak = 0
    for (const w of plan.weeks.filter(x => x.n > 0 && x.type !== 'race' && x.type !== 'deload'))
      for (const { session: s } of daysOf(w)) if (s && isLongRun(s)) peak = Math.max(peak, sessionKmSelfPaced(s) ?? 0)
    return peak > 0 && peak < GENERATION_CONFIG.FINISH_GOAL_RUNWALK_MIN_PEAK_LR_KM
      ? [{ rule_id: 'INV-PLAN-RUNWALK-ADEQUATE', week: PLAN, day: null, detail: `peak long run ${peak.toFixed(1)} km` }] : []
  },

  // §117 Am. 4: run-walk is never the answer for a volume-capped injury.
  // 🔴 C1: the RUNNER's injury chips, not the plan's stamped list — a plan that lost the stamp was passing.
  'INV-PLAN-RUNWALK-CAP-NOT-REDUCED': (plan, ctx) => plan.meta.finish_goal_run_walk && hasVolumeCappedInjuryHistory(injuriesOf(ctx))
    ? [{ rule_id: 'INV-PLAN-RUNWALK-CAP-NOT-REDUCED', week: PLAN, day: null, detail: 'run-walk with a volume-capped injury' }] : [],

  // §80 Am. 1: a long-run shortfall note that blames weekly volume is wrong when an injury caps the volume, and
  // wrong when the long run already sits at its minute cap.
  // 🔴 C1: the race distance and the injury list are the RUNNER's, not the plan's stamps.
  'INV-PLAN-LR-SHORTFALL-CAUSE': (plan, ctx) => {
    const { profile } = ctx
    const note = plan.meta.long_run_shortfall_note
    if (typeof note !== 'string' || !note.length || !note.includes('your weekly volume is what limits it')) return []
    const km = raceKm(ctx)
    const cap = km > 0 ? longCapMinsFor(km, profile) : 0
    let lr = 0
    for (const w of plan.weeks.filter(x => x.n >= 1 && x.type !== 'race'))
      for (const { session: s } of daysOf(w)) if (s && isLongRun(s) && typeof s.duration_mins === 'number') lr = Math.max(lr, s.duration_mins)
    const out: Raw[] = []
    if (hasVolumeCappedInjuryHistory(injuriesOf(ctx))) out.push({ rule_id: 'INV-PLAN-LR-SHORTFALL-CAUSE', week: PLAN, day: null, detail: 'blames volume for an injury cap' })
    if (cap > 0 && lr > 0 && lr + GENERATION_CONFIG.LONG_RUN_AT_CAP_TOLERANCE_MINS >= cap) out.push({ rule_id: 'INV-PLAN-LR-SHORTFALL-CAUSE', week: PLAN, day: null, detail: vs('blames volume at the minute cap', lr, cap) })
    return out
  },
}
Object.assign(PREDICATES, BATCH_18)

const BATCH_19: Partial<Record<RuleId, Predicate>> = {
  // §1: across the main plan, quality sessions are at most the distance's share of running sessions (not on a
  // maintenance profile). The COUNT is done here (planQualityCounts is the producer's too); the per-session
  // classification still goes through isQualitySession, the shared classification owner the HLD allows, so a
  // misclassification there is shared by both sides.
  'INV-PLAN-INTENSITY-DISTRIBUTION': (plan, { input }) => {
    const dist = GENERATION_CONFIG.INTENSITY_DISTRIBUTION[raceDistanceKey(input.race_distance_km) as keyof typeof GENERATION_CONFIG.INTENSITY_DISTRIBUTION]
    if (!dist || plan.meta.volume_profile === 'maintenance') return []
    const weeks = GENERATION_CONFIG.INTENSITY_DISTRIBUTION_COUNTS_FOUNDATION_WEEKS ? plan.weeks : plan.weeks.filter(w => w.n >= 1)
    let runs = 0, hard = 0
    for (const w of weeks) for (const { session: s } of daysOf(w)) {
      if (!s || s.type === 'rest' || s.type === 'strength' || s.type === 'cross-train') continue
      runs++
      if (isQualitySession(s)) hard++
    }
    return runs > 0 && (hard / runs) * 100 > dist.max_quality_session_pct
      ? [{ rule_id: 'INV-PLAN-INTENSITY-DISTRIBUTION', week: PLAN, day: null, detail: `${((hard / runs) * 100).toFixed(1)}% quality` }] : []
  },

  // §25: race-pace long runs in the build sit only in its last RACE_PACE_LR_BUILD_WEEKS non-deload weeks, and never
  // three weeks running.
  'INV-PLAN-RACE-PACE-LR-BUILD-WINDOW': plan => {
    const main = plan.weeks.filter(w => w.n >= 1)
    const seg = (w: Week) => daysOf(w).some(x => !!x.session && isLongRun(x.session) && Boolean(x.session.lr_segment_pace))
    const out: Raw[] = []
    const build = (plan.phases ?? []).find(p => p.name === 'build')
    if (build?.end_week != null) {
      const legal = new Set<number>()
      for (let n = build.end_week, placed = 0; n >= (build.start_week ?? 1) && placed < GENERATION_CONFIG.RACE_PACE_LR_BUILD_WEEKS; n--) {
        const wk = main.find(x => x.n === n)
        if (!wk || isDeloadWeek(wk)) continue
        legal.add(n); placed++
      }
      for (const w of main) if (w.phase === 'build' && seg(w) && !legal.has(w.n)) out.push({ rule_id: 'INV-PLAN-RACE-PACE-LR-BUILD-WINDOW', week: w.n, day: null, detail: 'segment long run outside the build window' })
    }
    // 🔴 ADR027-B3-STRICT-01 / sitting B6 — EVERY STREAK, NOT ONLY THE FIRST. `validatePlan`
    // `break`s after one finding, so a plan with three segment long runs in weeks 3-5 AND again in
    // weeks 9-11 reports one violation and the second block is invisible: the runner is told about
    // one stretch of back-to-back race-pace long runs while another goes unmentioned. The board:
    // *"Report every streak."*
    //
    // ⚠️ ONE FINDING PER STREAK, NOT PER WEEK IN IT. `run` resets after reporting, so a run of
    // five reports once at week 3 and again only if a fresh streak reaches three — otherwise a
    // long stretch would push a finding on every week past the third and bury the count.
    let run = 0
    for (const w of main) {
      run = seg(w) ? run + 1 : 0
      if (run >= 3) { out.push({ rule_id: 'INV-PLAN-RACE-PACE-LR-BUILD-WINDOW', week: w.n, day: null, detail: 'three segment long runs in a row' }); run = 0 }
    }
    return out
  },
}
Object.assign(PREDICATES, BATCH_19)

const BATCH_20: Partial<Record<RuleId, Predicate>> = {
  // §106: across base/build/peak (no taper, deload or race week) no week falls more than MAX_DELIVERED_DECLINE_PCT
  // below week 1. Always a warning today (the registry notes a planned promotion; that is not a condition).
  'INV-PLAN-NOT-DETRAINING': plan => {
    const prog = plan.weeks.filter(w => w.n >= 1 && w.phase !== 'taper' && !isDeloadWeek(w) && w.type !== 'race'
      && !daysOf(w).some(x => x.session?.type === 'race'))
    if (prog.length < 2) return []
    const w1 = prog[0].weekly_km ?? 0, low = Math.min(...prog.map(w => w.weekly_km ?? 0))
    if (!(w1 > 0 && low > 0)) return []
    const pct = ((w1 - low) / w1) * 100
    return pct > GENERATION_CONFIG.MAX_DELIVERED_DECLINE_PCT
      ? [{ rule_id: 'INV-PLAN-NOT-DETRAINING', week: prog.find(w => (w.weekly_km ?? 0) === low)?.n ?? PLAN, day: null, detail: `${pct.toFixed(0)}% below week 1` }] : []
  },

  // §23: the peak phase reaches the plan's highest volume (within a plateau tolerance). CONDITIONAL severity: a
  // warning on a maintenance profile, an error otherwise.
  // 🔴 C1: the volumes compared are the DELIVERED sessions, not the weeks' labels — "is the runner's
  // biggest week in the peak phase" is a question about what they run. ⚠️ `volume_profile` sets the
  // severity and stays: a construction record (see `levelIntensity`).
  // 🔑 AND IT PRICES EVERY MAIN WEEK, SO THE UNPRICEABLE CASE NEEDED ITS DIRECTION WORKED OUT RATHER
  // THAN A REFLEX (code review, 2026-11-25). Unlike its two siblings — which price only the weeks they
  // compare — `max` here is over every non-deload main week, so one unpriceable BASE week is enough to
  // make the comparison incomplete. ⚠️ Refusing outright turns a REAL, specific finding into a vague
  // one; excluding the week silently is worse, because a lower `max` makes `peak >= max × 0.9` EASIER
  // and so hides an inversion. The resolution is neither: an unknown week can only RAISE `max`, which
  // can only make an inversion worse, so a finding already demonstrated at the known maximum is
  // reported, and only an absence of one is uncertain. ⚠️ A PEAK week that cannot be priced is one
  // side of the comparison itself, so that refuses immediately.
  'INV-PLAN-PEAK-IN-PEAK-PHASE': (plan, ctx) => {
    const nd = plan.weeks.filter(w => w.n > 0 && w.type !== 'race' && w.type !== 'deload')
    const peak = nd.filter(w => w.phase === 'peak')
    if (nd.length <= 1 || !peak.length) return []
    const easy = pricingEasyPace(plan, ctx)
    const priced = nd.map(w => ({ w, km: deliveredKm(w, easy) }))
    deliveredKmAll(peak, easy)   // throws → UNVERIFIED: a peak week is one side of the comparison
    const known = priced.filter((x): x is { w: Week; km: number } => x.km != null)
    const max = Math.max(...known.map(x => x.km))
    const clears = known.some(x => x.w.phase === 'peak' && x.km >= max * (1 - GENERATION_CONFIG.PEAK_INVERSION_MATERIAL_PCT / 100))
    if (clears) {
      // No inversion at the known maximum. An unpriceable week could hold a higher one, and that would
      // CREATE an inversion, so silence here would be a pass on an unfinished comparison.
      if (priced.some(x => x.km == null)) throw new Error('a main week\'s delivered volume cannot be priced')
      return []
    }
    return [{ rule_id: 'INV-PLAN-PEAK-IN-PEAK-PHASE', week: (known.find(x => x.km === max)?.w ?? nd[0]).n, day: null,
      detail: vs('peak phase short of the plan max', Math.max(0, ...known.filter(x => x.w.phase === 'peak').map(x => x.km)), max), severity: plan.meta.volume_profile === 'maintenance' ? 'warn' : 'error' }]
  },
}
Object.assign(PREDICATES, BATCH_20)

const BATCH_21: Partial<Record<RuleId, Predicate>> = {
  // §52: no single session (of any running kind) is more than LONG_RUN_MAX_PCT_OF_WEEKLY of its week; a foundation
  // week with under three runs is exempt. CONDITIONAL severity: warn on a maintenance profile, error otherwise.
  // The week before race week is exempt when it holds no long run: §26 Am. 1 took it out, and the rest is then a large share.
  'INV-PLAN-LR-MAX-WEEKLY-PCT': plan => {
    const cap = GENERATION_CONFIG.LONG_RUN_MAX_PCT_OF_WEEKLY / 100
    const severity = plan.meta.volume_profile === 'maintenance' ? 'warn' as const : 'error' as const
    const eased = plan.weeks[plan.weeks.findIndex(w => Object.values(w.sessions ?? {}).some(s => s?.type === 'race')) - 1]
    return plan.weeks.filter(w => w.type !== 'race' && w.type !== 'deload' && w.weekly_km > 0).flatMap(w => {
      if (w === eased && !running(w).some(({ session: s }) => isLongRun(s))) return []
      if (w.phase === 'foundation' && daysOf(w).filter(x => x.session && x.session.type !== 'rest' && x.session.type !== 'cross-train').length < 3) return []
      return daysOf(w).flatMap(({ day, session: s }) => {
        if (!s || s.type === 'strength' || s.type === 'rest') return []
        const km = sessionKmSelfPaced(s)
        return km != null && km / w.weekly_km > cap + 0.005
          ? [{ rule_id: 'INV-PLAN-LR-MAX-WEEKLY-PCT' as RuleId, week: w.n, day, detail: `a session at ${Math.round((km / w.weekly_km) * 100)}% of the week: ${r2(km)} of ${r2(w.weekly_km)} km`, severity }] : []
      })
    })
  },

  // §47 Am. 2–3: a peak step-back week (stamped, or by its legacy note) delivers less than the week before it, unless
  // every easy run is at the floor; when the long run's §52 share floor sits above the previous week, it is a declared
  // residual (warn), otherwise an error. Non-injury runners only. CONDITIONAL severity.
  'INV-PLAN-PEAK-STEPBACK-VOLUME': (plan, { input }) => {
    if ((input.injury_history ?? []).length !== 0) return []
    const tol = GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM, minEasy = GENERATION_CONFIG.MIN_SESSION_DISTANCE_KM.easy
    const out: Raw[] = []
    for (let i = 1; i < plan.weeks.length; i++) {
      const w = plan.weeks[i], prev = plan.weeks[i - 1]
      if (w.phase !== 'peak' || w.type === 'deload') continue
      const lr = Object.values((w.sessions ?? {}) as Record<string, Session | undefined>).find(s => !!s && isLongRun(s))
      const stepBack = w.peak_stepback === true || (lr?.coach_notes ?? []).some(n => n?.includes('Step-back week. Easy aerobic'))
      if (!lr || !stepBack || !prev || prev.type === 'deload' || w.weekly_km <= prev.weekly_km + tol) continue
      const easies = daysOf(w).map(x => x.session).filter((s): s is Session => !!s && s.type === 'easy' && s.role !== 'long_run')
      if (easies.every(s => (s.distance_km != null ? s.distance_km <= minEasy + 0.01 : true))) continue
      const floor = lr.distance_km != null && lr.distance_km > 0 ? lr.distance_km / (GENERATION_CONFIG.LONG_RUN_MAX_PCT_OF_WEEKLY / 100) : null
      out.push(floor != null && floor > prev.weekly_km + tol
        ? { rule_id: 'INV-PLAN-PEAK-STEPBACK-VOLUME', week: w.n, day: null, detail: vs('§52 share floor above the previous week', w.weekly_km, prev.weekly_km), severity: 'warn' }
        : { rule_id: 'INV-PLAN-PEAK-STEPBACK-VOLUME', week: w.n, day: null, detail: vs('step-back week climbs', w.weekly_km, prev.weekly_km), severity: 'error' })
    }
    return out
  },
}
Object.assign(PREDICATES, BATCH_21)

/** A step length in minutes: `"8 min"` or `"m:ss"`; anything else is 0, as validatePlan reads it. */
const stepMins = (len: unknown): number => {
  const t = String(len ?? '')
  const m = /^(\d+(?:\.\d+)?)\s*min/.exec(t)
  if (m) return Number(m[1])
  const c = /^(\d+):(\d{2})$/.exec(t)
  return c ? Number(c[1]) + Number(c[2]) / 60 : 0
}
const LEVEL_RANK = { beginner: 0, intermediate: 1, experienced: 2 } as const

/** A week's quality sessions with their day, tolerating a day that holds a list (validatePlan's goal-pace block). */
const qualityOf = (w: Week) => daysOf(w).flatMap(({ day, session: v }) =>
  ((Array.isArray(v) ? v : [v]) as (Session | undefined)[]).filter((s): s is Session => !!s && s.type === 'quality').map(s => ({ day, s })))

const BATCH_22: Partial<Record<RuleId, Predicate>> = {
  // §98: the onset yield ladder never walks past its ungated bound. ⚠️ A SELF-LABEL READ, ported faithfully: both
  // numbers are the planner's own `meta.onset_yield` stamp. Raised for the board batch.
  'INV-PLAN-ONSET-YIELD-BOUNDED': plan => {
    const y = plan.meta.onset_yield
    return y && y.effective > y.bound ? [{ rule_id: 'INV-PLAN-ONSET-YIELD-BOUNDED', week: PLAN, day: null, detail: `effective ${y.effective} over bound ${y.bound}` }] : []
  },

  // §7: a quality session sits at least MIN_HOURS_BETWEEN_QUALITY_AND_LONG (in whole days) from the week's first
  // long run, counting round the week. Written here, not shared: the old helper is also the reshape path's.
  'INV-PLAN-QUALITY-LONG-SPACING': plan => {
    const minDays = Math.ceil(GENERATION_CONFIG.MIN_HOURS_BETWEEN_QUALITY_AND_LONG / 24)
    return plan.weeks.filter(governed).flatMap(w => {
      const week = DAYS.map(d => w.sessions?.[d])
      const li = week.findIndex(s => !!s && isLongRun(s))
      if (li < 0) return []
      return week.flatMap((s, qi) => {
        if (s?.type !== 'quality') return []
        const gap = Math.min(Math.abs(qi - li), 7 - Math.abs(qi - li))
        return gap < minDays ? [{ rule_id: 'INV-PLAN-QUALITY-LONG-SPACING' as RuleId, week: w.n, day: DAYS[qi], detail: `${gap} day(s) from the long run` }] : []
      })
    })
  },

  // Every placed catalogue row sits inside its distance and level eligibility, except a taper race-specific row
  // where no race-specific taper row fits this runner at all. 🔴 C1: the level is the RUNNER's.
  'INV-PLAN-CATALOGUE-ELIGIBLE': (plan, ctx) => {
    const { input } = ctx
    const level = levelIntensity(ctx) as keyof typeof LEVEL_RANK
    const dk = raceDistanceKey(input.race_distance_km)
    const R = LEVEL_RANK as Record<string, number>
    const fits = (r: (typeof V1_SESSION_CATALOGUE)[number]) => R[r.fitness_level_min] <= R[level]
      && (r.fitness_level_max == null || R[level] <= R[r.fitness_level_max])
    return plan.weeks.filter(w => w.n >= 1).flatMap(w => qualityOf(w).flatMap(({ day, s }) => {
      const row = s.catalogue_id ? V1_SESSION_CATALOGUE.find(r => r.id === s.catalogue_id) : undefined
      if (!row) return []
      const fitsDistance = row.distance_eligibility.includes(dk)
      const noFittingTaperRow = w.phase === 'taper' && row.category === 'race_specific' && fitsDistance
        && !V1_SESSION_CATALOGUE.some(r => r.category === 'race_specific' && r.phase_eligibility.includes('taper') && r.distance_eligibility.includes(dk) && fits(r))
      return (!fitsDistance || !fits(row)) && !noFittingTaperRow
        ? [{ rule_id: 'INV-PLAN-CATALOGUE-ELIGIBLE' as RuleId, week: w.n, day, detail: `${row.id} outside its eligibility` }] : []
    }))
  },

  // §22 Am. 3: on a 5K time goal (or a beginner's 10K), second-half build/peak goal-pace work comes as reps, never one
  // long continuous step; beginner goal-pace reps stay under their session total. The SCOPE reads the goal as the
  // runner STATED it, as validatePlan does (not the normalised one). 🔴 C1: the level is the RUNNER's.
  'INV-PLAN-GOAL-PACE-SHAPE': (plan, ctx) => {
    const { input, profile } = ctx
    const level = levelIntensity(ctx)
    const dk = raceDistanceKey(input.race_distance_km)
    const half = Math.ceil(plan.weeks.filter(w => w.n >= 1).length / 2)
    const scope = profile.race.goal_stated === 'time_target' && (dk === '5K' || (dk === '10K' && level === 'beginner'))
    return plan.weeks.filter(w => w.n >= 1).flatMap(w => qualityOf(w).flatMap(({ day, s }) => {
      if (classifyStimulus(s) !== 'race_pace') return []
      const work = (s.derived_set?.blocks ?? []).flatMap(b => (b.steps ?? []).map(st => ({ st, repeat: typeof b.repeat === 'number' ? b.repeat : 1 })))
        .filter(x => x.st.role === 'work' && x.st.pace_mode === 'target')
      const out: Raw[] = []
      if (scope && w.n > half && (w.phase === 'build' || w.phase === 'peak')) {
        const longest = Math.max(0, ...work.filter(x => x.repeat <= 1).map(x => stepMins(x.st.length)))
        if (longest > GENERATION_CONFIG.GOAL_PACE_CONTINUOUS_MAX_MINS) out.push({ rule_id: 'INV-PLAN-GOAL-PACE-SHAPE', week: w.n, day, detail: `${longest} min continuous` })
      }
      if (s.catalogue_id === 'beginner_goal_pace_reps') {
        const mins = work.reduce((n, x) => n + stepMins(x.st.length) * x.repeat, 0)
        if (mins > GENERATION_CONFIG.BEGINNER_GOAL_PACE_MAX_SESSION_MINS) out.push({ rule_id: 'INV-PLAN-GOAL-PACE-SHAPE', week: w.n, day, detail: `${mins} min at goal pace` })
      }
      return out
    }))
  },

  // §120: HM-pace reps on a time-goal plan run within 3% of the goal pace (or, in the weeks a trial's withholding governs,
  // of the runner's own race pace: §120 Am. 2's trial clause).
  'INV-PLAN-RACE-ANCHOR-MATCHES-GOAL': (plan, { profile }) => {
    const goal = profile.race.goal === 'time_target' && plan.meta.goal_pace_per_km ? parsePaceMidpoint(plan.meta.goal_pace_per_km) : null
    if (goal == null) return []
    return plan.weeks.flatMap(w => daysOf(w).flatMap(({ session: s }) => {
      if (!s || s.catalogue_id !== 'hm_pace_intervals') return []
      const step = s.derived_set?.blocks.flatMap(b => b.steps).find(st => st.role === 'work' && st.pace)
      const mid = step?.pace ? parsePaceMidpoint(step.pace) : null
      const own = trialRacePaces(plan, w.n)   // §120 Am. 2's trial clause: the runner's own race pace stands in
      const targets = own.length ? own : [goal]
      return mid != null && targets.every(t => Math.abs(mid - t) / t > 0.03) ? [{ rule_id: 'INV-PLAN-RACE-ANCHOR-MATCHES-GOAL' as RuleId, week: w.n, day: null, detail: `work at ${step!.pace}` }] : []
    }))
  },

  // §120, §85: a quality header pace is its single work pace, within 3%. CONDITIONAL severity: warn when the header
  // is the goal pace (the goal-pace override against §85's shield, still open), error otherwise.
  'INV-PLAN-HEADER-PACE-MATCHES-WORK': plan => {
    const goal = plan.meta.goal_pace_per_km ? parsePaceMidpoint(plan.meta.goal_pace_per_km) : null
    return plan.weeks.flatMap(w => daysOf(w).flatMap(({ session: s }) => {
      if (!s || s.type !== 'quality' || !s.pace_target || !s.derived_set) return []
      const paces = new Set(s.derived_set.blocks.flatMap(b => b.steps).filter(st => st.role === 'work' && st.pace).map(st => st.pace as string))
      if (paces.size !== 1) return []
      const work = parsePaceMidpoint(Array.from(paces)[0]), header = parsePaceMidpoint(s.pace_target)
      if (work == null || header == null || Math.abs(work - header) / work <= 0.03) return []
      const override = goal != null && Math.abs(header - goal) / goal <= 0.03
      return [{ rule_id: 'INV-PLAN-HEADER-PACE-MATCHES-WORK' as RuleId, week: w.n, day: null, detail: `header ${s.pace_target}`, severity: override ? 'warn' as const : 'error' as const }]
    }))
  },

  // §93 (§5): a time-goal plan over 6 km has SOME race-specific work in its peak key sessions (quality, plus any
  // long run that is itself race-specific). 🔴 C1: the race distance is the RUNNER's, not the plan's stamp.
  'INV-PLAN-PEAK-SPECIFICITY': (plan, ctx) => {
    const { profile } = ctx
    if (profile.race.goal !== 'time_target' || !(raceKm(ctx) > 6)) return []
    let key = 0, specific = 0
    for (const w of plan.weeks.filter(x => x.n >= 1 && x.phase === 'peak' && x.type !== 'deload' && x.type !== 'race')) {
      for (const { session: s } of daysOf(w)) {
        if (!s) continue
        const lr = isLongRun(s)
        if (s.type !== 'quality' && !lr) continue
        const row = catalogueRowFor(s, V1_SESSION_CATALOGUE)
        const isSpecific = row?.category === 'race_specific' || row?.category === 'ultra_specific'
        if (lr && !isSpecific) continue
        key++
        if (isSpecific) specific++
      }
    }
    return key > 0 && specific === 0 ? [{ rule_id: 'INV-PLAN-PEAK-SPECIFICITY', week: PLAN, day: null, detail: `0 of ${key} peak key sessions race-specific` }] : []
  },

  // §19 Am. 2: a rep-scaled v2 row is delivered with at least REP_ROW_MIN_REPS reps in each rep block.
  'INV-PLAN-REPEATS-REPEAT': plan => plan.weeks.flatMap(w => daysOf(w).flatMap(({ day, session: s }) => {
    if (!s?.derived_set) return []
    const row = catalogueRowFor(s)
    const shape = row?.main_set_structure as { version?: number; sizing?: { scaling?: string }; blocks?: { label?: string; repeat?: unknown }[] } | undefined
    if (!shape || shape.version !== 2 || shape.sizing?.scaling !== 'reps') return []
    const labels = new Set((shape.blocks ?? []).filter(b => typeof b.repeat === 'object' && b.repeat !== null).map(b => b.label))
    return (s.derived_set.blocks ?? []).filter(b => labels.has(b.label) && typeof b.repeat === 'number' && b.repeat < GENERATION_CONFIG.REP_ROW_MIN_REPS)
      .map(b => ({ rule_id: 'INV-PLAN-REPEATS-REPEAT' as RuleId, week: w.n, day, detail: `${b.repeat} rep` }))
  })),

  // §19 Am. 2: a race-specific v2 row priced at the rep floor runs at most RACE_SPECIFIC_MAX_RACE_SHARE of the race
  // distance at race pace. A row whose work is not all distance-measured, or is band-sized, is not priced here.
  'INV-PLAN-RACE-SPECIFIC-RACE-SHARE': (plan, { input }) => {
    const cap = GENERATION_CONFIG.RACE_SPECIFIC_MAX_RACE_SHARE, raceKm = input.race_distance_km
    if (!(raceKm > 0)) return []
    return plan.weeks.flatMap(w => daysOf(w).flatMap(({ day, session: s }) => {
      if (!s?.derived_set) return []
      const row = catalogueRowFor(s)
      if (!row || row.category !== 'race_specific') return []
      const shape = row.main_set_structure as { version?: number; blocks?: { label?: string; steps?: { role?: string; length?: { kind?: string; m?: number } }[] }[] }
      if (shape.version !== 2) return []
      let km = 0
      for (const rb of shape.blocks ?? []) {
        const work = (rb.steps ?? []).filter(st => st.role === 'work')
        if (work.length === 0) continue
        const got = (s.derived_set.blocks ?? []).find(b => b.label === rb.label)
        if (!work.every(st => st.length?.kind === 'distance') || !got || got.repeat !== GENERATION_CONFIG.REP_ROW_MIN_REPS) return []
        km += got.repeat * work.reduce((a, st) => a + (st.length?.m ?? 0), 0) / 1000
      }
      return km > cap * raceKm + 1e-9 ? [{ rule_id: 'INV-PLAN-RACE-SPECIFIC-RACE-SHARE' as RuleId, week: w.n, day, detail: `${km.toFixed(1)} km at race pace` }] : []
    }))
  },
}
Object.assign(PREDICATES, BATCH_22)

// 🔴 C1: `checkerFitness` is GONE. `validatePlan`'s four-step fallback
// (`meta.fitness_intensity_level ?? input.fitness_intensity_level ?? input.fitness_level ?? meta.fitness_level`)
// started at the plan's own meta and could end there too, so the LEVEL a catalogue-row rule judged by was
// the plan's label for its runner. Its two callers read `levelIntensity` now, like every other level rule.

const BATCH_23: Partial<Record<RuleId, Predicate>> = {
  // §5: on a race of 21 km or less, the first VO2max session leaves VO2MAX_ONSET_MIN_ADAPTATION_WEEKS before the taper,
  // when the plan is long enough to (and an intensity re-entry window does not cover the deadline).
  'INV-PLAN-VO2MAX-ONSET': (plan, { input }) => {
    const firstBuild = plan.weeks.find(w => w.phase === 'build')?.n
    const taperStart = plan.weeks.find(w => w.phase === 'taper')?.n
    if (firstBuild == null || taperStart == null || !(input.race_distance_km <= 21)) return []
    const vo2 = plan.weeks.filter(w => Object.values(w.sessions ?? {}).some(s => s && s.type === 'quality' && classifyStimulus(s) === 'vo2max')).map(w => w.n)
    if (vo2.length === 0) return []
    const min = GENERATION_CONFIG.VO2MAX_ONSET_MIN_ADAPTATION_WEEKS
    const deadline = plan.weeks.length - ((plan.weeks.length - taperStart) + 1) - min
    let firstUnprotected: number | null = null
    if (plan.meta.intensity_reentry_active) {
      const budget = plan.meta.intensity_reentry_weeks ?? 0
      let seen = 0
      for (const w of plan.weeks) {
        if (w.n < 1 || !Object.values(w.sessions ?? {}).some(s => s && s.type === 'quality')) continue
        if (seen >= budget) { firstUnprotected = w.n; break }
        seen++
      }
    }
    const blocked = !!plan.meta.intensity_reentry_active && (firstUnprotected === null || firstUnprotected > deadline)
    return deadline >= firstBuild && !blocked && taperStart - vo2[0] < min
      ? [{ rule_id: 'INV-PLAN-VO2MAX-ONSET', week: vo2[0], day: null, detail: `first VO2max ${taperStart - vo2[0]} week(s) before the taper` }] : []
  },

  // §105: on a time-goal race over 30 km, marathon-pace work exists away from the long run.
  'INV-PLAN-MARATHON-RACE-PACE-NOT-ONLY-LONG-RUN': (plan, { input, profile }) => {
    if (!(input.race_distance_km > 30) || profile.race.goal !== 'time_target') return []
    const rp = plan.weeks.filter(w => w.n >= 1).flatMap(w => Object.values(w.sessions ?? {}))
      .filter((s): s is Session => !!s && s.type !== 'rest' && s.type !== 'race' && classifyStimulus(s) === 'race_pace')
    return rp.length > 0 && rp.every(s => isLongRun(s)) ? [{ rule_id: 'INV-PLAN-MARATHON-RACE-PACE-NOT-ONLY-LONG-RUN', week: PLAN, day: null, detail: `all ${rp.length} in the long run` }] : []
  },

  // ADR-018: a quality session whose label names a catalogue row carries that row's stamp.
  'INV-PLAN-CATALOGUE-LINK': plan => plan.weeks.flatMap(w => daysOf(w).flatMap(({ day, session: s }) =>
    s && isQualitySession(s) && !s.catalogue_id && V1_SESSION_CATALOGUE.some(r => r.name === s.label)
      ? [{ rule_id: 'INV-PLAN-CATALOGUE-LINK' as RuleId, week: w.n, day, detail: 'named row, no stamp' }] : [])),

  // ADR-019: a session from a version-2 row carries a non-empty derived set.
  'INV-PLAN-DERIVED-SET': plan => plan.weeks.flatMap(w => daysOf(w).flatMap(({ day, session: s }) => {
    if (!s?.catalogue_id) return []
    const row = V1_SESSION_CATALOGUE.find(r => r.id === s.catalogue_id)
    const shape = row?.main_set_structure as { version?: unknown } | undefined
    if (!shape || typeof shape !== 'object' || shape.version !== 2) return []
    const d = s.derived_set as { blocks?: unknown[] } | undefined
    return !d || !Array.isArray(d.blocks) || d.blocks.length === 0 ? [{ rule_id: 'INV-PLAN-DERIVED-SET' as RuleId, week: w.n, day, detail: `${row!.id} with no derived set` }] : []
  })),

  // §104: a time-goal peak does not fill two or more race-specific slots with one row while another eligible row exists.
  // 🔴 C1: the level is the RUNNER's, not validatePlan's four-step fallback starting at the plan's own meta.
  'INV-PLAN-RACE-SPECIFIC-VARIETY': (plan, ctx) => {
    const { input, profile } = ctx
    if (profile.race.goal !== 'time_target') return []
    const dk = raceDistanceKey(input.race_distance_km)
    const fitness = levelIntensity(ctx)
    const R = LEVEL_RANK as Record<string, number>
    const slots = plan.weeks.filter(w => w.phase === 'peak' && w.type !== 'race')
      .flatMap(w => Object.values(w.sessions ?? {}).filter((s): s is Session => s != null && !!s.catalogue_id && !isLongRun(s)).map(s => ({ week: w.n, id: s.catalogue_id! })))
      .filter(x => V1_SESSION_CATALOGUE.find(r => r.id === x.id)?.category === 'race_specific')
    const used = new Set(slots.map(x => x.id))
    if (!(slots.length >= 2 && used.size === 1)) return []
    const only = Array.from(used)[0]
    const rank = fitness ? R[fitness] : undefined
    const alt = V1_SESSION_CATALOGUE.filter(r => r.category === 'race_specific' && r.id !== only
      && (r.distance_eligibility as readonly string[]).includes(dk) && (r.phase_eligibility as readonly string[]).includes('peak')
      && (r.main_set_structure as { type?: string } | undefined)?.type !== 'long_run_with_segment'
      && (rank === undefined || (R[r.fitness_level_min] <= rank && (r.fitness_level_max == null || rank <= R[r.fitness_level_max]))))
    return alt.length > 0 ? [{ rule_id: 'INV-PLAN-RACE-SPECIFIC-VARIETY', week: slots[0].week, day: null, detail: `${slots.length} slots, one row (${only})` }] : []
  },

  // §79: an upward level declaration never raises the peak target above the assessed level's band.
  // 🔴 C1: the DECLARED and STRUCTURAL levels and the race distance are the RUNNER's now.
  // ⚠️ `peak_km_target` STAYS, and that is a decision with a measurement behind it: §79's subject IS the
  // target ("a declaration never raises the peak TARGET"), so swapping in the delivered peak asks a
  // different question — one ADR-022 already governs, with its curve-vs-delivered divergence declared.
  // Measured on the live fleet 2026-11-25: the delivered reading fires on 1 of 44 plans, at 38.5 km
  // against a 38 km beginner band, which is a rounding-grade curve-vs-delivered divergence, not a declaration defect.
  // A construction record, like the stored request and the staged door the ruling keeps readable.
  'INV-PLAN-USER-LEVEL-NO-UPWARD-TONNAGE': (plan, ctx) => {
    const declared = ctx.profile.levels.declared?.value, structural = levelStructural(ctx), target = plan.meta.peak_km_target
    const R = LEVEL_RANK as Record<string, number>
    if (!declared || typeof target !== 'number' || !(R[declared] > R[structural])) return []
    const band = GENERATION_CONFIG.PEAK_KM_BY_LEVEL[raceDistanceKey(raceKm(ctx))]
    return target > band[structural] ? [{ rule_id: 'INV-PLAN-USER-LEVEL-NO-UPWARD-TONNAGE', week: PLAN, day: null, detail: `peak target ${target} over the ${structural} band` }] : []
  },

  // §117 (Am. 3, Am. 9): on a run-walk plan every run carries the interval, except a quality session, which never does.
  'INV-PLAN-RUNWALK-PRESCRIBED': plan => !plan.meta.run_walk_prescribed ? [] : plan.weeks.flatMap(w => daysOf(w).flatMap(({ session: s }) => {
    if (!s || s.type === 'rest' || s.type === 'cross-train' || s.type === 'strength') return []
    if (isQualitySession(s)) return s.run_walk_strategy ? [{ rule_id: 'INV-PLAN-RUNWALK-PRESCRIBED' as RuleId, week: w.n, day: null, detail: 'interval on a quality session' }] : []
    return !s.run_walk_strategy ? [{ rule_id: 'INV-PLAN-RUNWALK-PRESCRIBED' as RuleId, week: w.n, day: null, detail: 'no interval' }] : []
  })),

  // §83, §44: the fastest threshold-class quality session is not faster than the fastest VO2max-class one beyond the
  // tolerance, unless the plan declares the goal beyond measured fitness with a non-comfortable difficulty band.
  // 🔑 §83 Amendment (ANCHOR-BAND-ORDERING-PAIR-01, 2026-12-16): the CLASS is the session's stamped row (VO2max
  // category or not), never the zone string, which ADR-026 made a function of the runner's own anchor: a T-pace tempo
  // reads `Zone 4` for a trained runner and joined the VO2max side, so the pair compared changed per runner. Goal-paced
  // work (stimulus `race_pace`) keeps the zone string, because its band is the zone table by ruling and its pace put it
  // there; so does a session whose row cannot be resolved (zone-table era). Re-derived here, not imported (independence).
  'INV-PLAN-INTENSITY-ORDERING': plan => {
    const tol = GENERATION_CONFIG.INTENSITY_ORDERING_TOLERANCE_PCT / 100
    // RECAL-CHECKER-PAST-WEEKS-01: compared within one fitness. After a time trial the weeks before it keep the old
    // paces, so the old fitness's threshold is not evidence against the new fitness's VO2 work.
    const groups = new Map<string, { vo2: { mid: number; week: number } | null; thr: { mid: number; week: number } | null }>()
    for (const w of plan.weeks) for (const s of Object.values(w.sessions ?? {})) {
      const at = pricedAt(plan, w.n), key = `${at.vdot}|${at.anchor}`
      if (!groups.has(key)) groups.set(key, { vo2: null, thr: null })
      const g = groups.get(key)!
      if (!s || s.type !== 'quality' || !s.pace_target) continue
      const mid = parsePaceMidpoint(s.pace_target)
      if (mid == null) continue
      const z = (s.zone ?? '').toLowerCase()
      const labelVo2 = z.includes('zone 4') || z.includes('zone 5'), labelThr = z.includes('zone 3') && !labelVo2
      const row = classifyStimulus(s) === 'race_pace' ? null : catalogueRowFor(s)
      const isVo2 = row ? row.category === 'vo2max' : labelVo2
      const isThr = row ? row.category !== 'vo2max' : labelThr
      if (isVo2 && (g.vo2 == null || mid < g.vo2.mid)) g.vo2 = { mid, week: w.n }
      if (isThr && (g.thr == null || mid < g.thr.mid)) g.thr = { mid, week: w.n }
    }
    const surfaced = plan.meta.goal_beyond_measured_fitness === true && plan.meta.difficulty_band !== undefined && plan.meta.difficulty_band !== 'comfortable'
    if (surfaced) return []
    return Array.from(groups.values()).flatMap(({ vo2, thr }) => !vo2 || !thr || !(thr.mid < vo2.mid * (1 - tol)) ? []
      : [{ rule_id: 'INV-PLAN-INTENSITY-ORDERING' as RuleId, week: thr.week, day: null, detail: vs('threshold faster than VO2', thr.mid, vo2.mid) }])
  },
}
Object.assign(PREDICATES, BATCH_23)

/** A quality session's main set in minutes, from the universal format (rule data), written here rather than through the
 *  session builder's `sessionSplit`: warm-up is the larger of its floor and its share, cool-down its share. */
const mainSetMins = (durationMins: number) => {
  const u = SESSION_FORMAT.UNIVERSAL
  return Math.max(0, durationMins - Math.max(u.quality_warmup_min_mins, durationMins * u.warmup_pct / 100) - durationMins * u.cooldown_pct / 100)
}

/** A VO2max session's WORK minutes: reps of the row's first work step, by time, or by distance at the session pace. */
function vo2WorkMins(s: Session): number | null {
  const reps = (s.derived_set as { blocks?: { repeat?: number }[] } | undefined)?.blocks?.[0]?.repeat
  if (typeof reps !== 'number') return null
  const row = s.catalogue_id ? V1_SESSION_CATALOGUE.find(r => r.id === s.catalogue_id) : undefined
  if (!row) return null
  const len = (row.main_set_structure as { blocks?: { steps?: { role?: string; length?: { kind?: string; secs?: number; m?: number } }[] }[] })
    .blocks?.[0]?.steps?.find(x => x.role === 'work')?.length
  if (!len) return null
  if (len.kind === 'duration' && typeof len.secs === 'number') return reps * (len.secs / 60)
  if (len.kind === 'distance' && typeof len.m === 'number') {
    const mid = parsePaceMidpoint(s.pace_target ?? '')
    return mid == null ? null : reps * (len.m / 1000) * mid
  }
  return null
}

const BATCH_24: Partial<Record<RuleId, Predicate>> = {
  // §93 Am. 1: a time-goal plan at a distance whose peak prefers race-specific work has at least one race-specific peak
  // quality session, unless a withheld anchor leaves no eligible race-specific row at all.
  // 🔴 C1: the level is the RUNNER's (was validatePlan's four-step fallback off the plan's own meta).
  'INV-PLAN-PEAK-RACE-SPECIFIC-REACHED': (plan, ctx) => {
    const { input, profile } = ctx
    const dk = raceDistanceKey(input.race_distance_km)
    const prefers = (GENERATION_CONFIG.TIME_TARGET_PEAK_RACE_SPECIFIC_DISTANCES as readonly string[]).includes(dk)
    const goalWithheld = plan.meta.goal_pace_withheld != null
    const withheld = plan.meta.hm_goal_anchor_withheld === true || goalWithheld
    const f = levelIntensity(ctx), R = LEVEL_RANK as Record<string, number>
    const rank = f ? R[f] : undefined
    const surviving = !withheld ? 1 : V1_SESSION_CATALOGUE.filter(r => r.category === 'race_specific'
      && (r.distance_eligibility as readonly string[]).includes(dk) && (r.phase_eligibility as readonly string[]).includes('peak')
      && (r.main_set_structure as { type?: string } | undefined)?.type !== 'long_run_with_segment'
      && !workAnchorsOf(r).includes('HM' as never) && !(goalWithheld && workAnchorsOf(r).includes('goal' as never))
      && (rank === undefined || (R[r.fitness_level_min] <= rank && (r.fitness_level_max == null || rank <= R[r.fitness_level_max])))).length
    if (profile.race.goal !== 'time_target' || !prefers || (withheld && surviving === 0)) return []
    const q = plan.weeks.filter(w => w.n >= 1 && w.phase === 'peak' && w.type !== 'deload')
      .flatMap(w => Object.values(w.sessions ?? {}).filter((s): s is Session => s?.type === 'quality'))
    return q.length > 0 && !q.some(s => catalogueRowFor(s, V1_SESSION_CATALOGUE)?.category === 'race_specific')
      ? [{ rule_id: 'INV-PLAN-PEAK-RACE-SPECIFIC-REACHED', week: PLAN, day: null, detail: `0 of ${q.length} peak quality race-specific` }] : []
  },

  // §8: the plan's largest paced VO2max work never exceeds its largest tempo or race-pace main set beyond the tolerance.
  'INV-PLAN-MAIN-SET-ORDERING': plan => {
    const max: Record<string, { mins: number; week: number }> = {}
    for (const w of plan.weeks) for (const s of Object.values(w.sessions ?? {})) {
      if (!s || !isQualitySession(s)) continue
      const stim = classifyStimulus(s)
      if (!stim || (stim === 'vo2max' && !s.pace_target)) continue
      const mins = stim === 'vo2max' ? (vo2WorkMins(s) ?? mainSetMins(s.duration_mins ?? 0)) : mainSetMins(s.duration_mins ?? 0)
      if (!max[stim] || mins > max[stim].mins) max[stim] = { mins, week: w.n }
    }
    const vo2 = max['vo2max']
    return (['tempo', 'race_pace'] as const).flatMap(k => vo2 && max[k] && vo2.mins > max[k].mins + GENERATION_CONFIG.MAIN_SET_ORDERING_TOLERANCE_MINS
      ? [{ rule_id: 'INV-PLAN-MAIN-SET-ORDERING' as RuleId, week: vo2.week, day: null, detail: vs(`VO2 over ${k}`, vo2.mins, max[k].mins) }] : [])
  },

  // §8, §88: paced VO2max work sits inside its dose band; a session whose work cannot be counted is held to the legacy
  // main-set ceiling instead.
  'INV-PLAN-VO2MAX-MAIN-SET-CAP': plan => {
    const tol = GENERATION_CONFIG.MAIN_SET_ORDERING_TOLERANCE_MINS
    return plan.weeks.flatMap(w => daysOf(w).flatMap(({ day, session: s }) => {
      if (!s || !isQualitySession(s) || classifyStimulus(s) !== 'vo2max' || !s.pace_target) return []
      const work = vo2WorkMins(s)
      const over = work == null
        ? mainSetMins(s.duration_mins ?? 0) > GENERATION_CONFIG.VO2MAX_MAIN_SET_MAX_MINS + tol
        : work < GENERATION_CONFIG.VO2MAX_WORK_MIN_MINS - tol || work > GENERATION_CONFIG.VO2MAX_WORK_MAX_MINS + tol
      return over ? [{ rule_id: 'INV-PLAN-VO2MAX-MAIN-SET-CAP' as RuleId, week: w.n, day, detail: work == null
        ? vs('over the legacy ceiling', mainSetMins(s.duration_mins ?? 0), GENERATION_CONFIG.VO2MAX_MAIN_SET_MAX_MINS)
        : vs('outside the work band', work, work < GENERATION_CONFIG.VO2MAX_WORK_MIN_MINS ? GENERATION_CONFIG.VO2MAX_WORK_MIN_MINS : GENERATION_CONFIG.VO2MAX_WORK_MAX_MINS) }] : []
    }))
  },
}
Object.assign(PREDICATES, BATCH_24)

/** Every shape noun a catalogue row can put in a label. */
const SHAPE_WORDS = new Set(V1_SESSION_CATALOGUE.map(r => goalPaceShapeWord(r)).filter((x): x is string => !!x))

const BATCH_25: Partial<Record<RuleId, Predicate>> = {
  // §40b Am. 4: an effort-governed session shows its row's declared zone and carries no HR band.
  'INV-PLAN-EFFORT-GOVERNED-NO-INVENTED-BAND': plan => plan.weeks.flatMap(w => daysOf(w).flatMap(({ day, session: s }) => {
    if (!s) return []
    const row = catalogueRowFor(s)
    if (!row || !isEffortGovernedRow(row)) return []
    const declared = zoneStringFromZoneKeys(row.intensity_zones)
    const out: Raw[] = []
    if (declared && s.zone !== declared) out.push({ rule_id: 'INV-PLAN-EFFORT-GOVERNED-NO-INVENTED-BAND', week: w.n, day, detail: `zone ${s.zone} against ${declared}` })
    if (typeof s.hr_target === 'string' && s.hr_target.trim().length > 0) out.push({ rule_id: 'INV-PLAN-EFFORT-GOVERNED-NO-INVENTED-BAND', week: w.n, day, detail: 'an HR target' })
    return out
  })),

  // §40b: a session from an effort-governed row carries no pace and is not named as goal-pace work. The row is found
  // by its stamp only (no label fallback), as validatePlan reads it.
  'INV-PLAN-EFFORT-GOVERNED-NOT-GOAL-PACED': plan => plan.weeks.flatMap(w => daysOf(w).flatMap(({ day, session: s }) => {
    if (!s?.catalogue_id) return []
    const row = V1_SESSION_CATALOGUE.find(r => r.id === s.catalogue_id)
    if (!row || !isEffortGovernedRow(row)) return []
    const pace = typeof s.pace_target === 'string' && s.pace_target.trim().length > 0
    return pace || /-pace /.test(s.label ?? '') ? [{ rule_id: 'INV-PLAN-EFFORT-GOVERNED-NOT-GOAL-PACED' as RuleId, week: w.n, day, detail: pace ? 'a pace target' : 'a goal-pace name' }] : []
  })),

  // §19, §53: a renamed label ending "-pace <shape>" names the shape the session delivers (its derived set, else its
  // row). The generic word, a purpose word, and a word no row produces are skipped.
  'INV-PLAN-LABEL-MATCHES-STRUCTURE': plan => plan.weeks.flatMap(w => daysOf(w).flatMap(({ day, session: s }) => {
    if (!s?.catalogue_id) return []
    const row = V1_SESSION_CATALOGUE.find(r => r.id === s.catalogue_id)
    if (!row || s.label === row.name) return []
    const m = /-pace ([a-z]+)$/i.exec((s.label ?? '').trim())
    if (!m) return []
    const claimed = m[1].toLowerCase()
    if (claimed === 'intervals' || claimed === 'sharpener') return []
    const delivered = s.derived_set?.blocks?.length ? goalPaceShapeWord({ main_set_structure: { version: 2, blocks: s.derived_set.blocks } }) : null
    const actual = delivered ?? goalPaceShapeWord(row)
    return actual && SHAPE_WORDS.has(claimed) && claimed !== actual ? [{ rule_id: 'INV-PLAN-LABEL-MATCHES-STRUCTURE' as RuleId, week: w.n, day, detail: `claims ${claimed}, is ${actual}` }] : []
  })),
}
Object.assign(PREDICATES, BATCH_25)

/** Can the runner's open days hold a quality session spaced from the plan's long-run day (the first one in a main
 *  week, in the plan's key order)? Written here; the planner's placement helper is not shared. */
function geometryHoldsQuality(plan: Plan, input: GeneratorInput): boolean {
  const blocked = normaliseDays(input.days_cannot_train)
  const open = DAYS.filter(d => !blocked.has(d))
  const longDay = plan.weeks.filter(w => w.n >= 1).flatMap(w => daysOf(w)).find(x => x.session && isLongRun(x.session))?.day
  if (longDay == null) return true
  const min = Math.ceil(GENERATION_CONFIG.MIN_HOURS_BETWEEN_QUALITY_AND_LONG / 24)
  const gap = (a: VerifierDay, b: VerifierDay) => { const d = Math.abs(DAYS.indexOf(a) - DAYS.indexOf(b)); return Math.min(d, 7 - d) }
  return open.some(d => d !== longDay && gap(d, longDay) >= min)
}

/** The total session length that yields a given main set: the inverse of `mainSetMins`, from SESSION_FORMAT. */
function totalForMainSet(main: number): number {
  const u = SESSION_FORMAT.UNIVERSAL
  const floored = (main + u.quality_warmup_min_mins) / (1 - u.cooldown_pct / 100)
  return floored * u.warmup_pct / 100 > u.quality_warmup_min_mins ? main / (1 - (u.warmup_pct + u.cooldown_pct) / 100) : floored
}

/** Minutes for a closed step length ("8 min", "1:30", "90 s", "400 m", "2 km", "same as the <x>"); null when open. */
function closedMins(raw: string, pace: number | null, siblings: { length?: string }[]): number | null {
  const s = raw.trim()
  const mirror = /^same as the (.+)$/i.exec(s)
  if (mirror) {
    const named = siblings.find(x => typeof x.length === 'string' && x.length !== s && x.length.includes(mirror[1]))
    return closedMins(named?.length ?? mirror[1], pace, [])
  }
  let m = /^(\d+(?:\.\d+)?)\s*min$/i.exec(s); if (m) return parseFloat(m[1])
  m = /^(\d+):(\d{2})$/.exec(s); if (m) return parseInt(m[1], 10) + parseInt(m[2], 10) / 60
  m = /^(\d+)\s*s$/i.exec(s); if (m) return parseInt(m[1], 10) / 60
  m = /^(\d+(?:\.\d+)?)\s*m$/i.exec(s); if (m) return pace == null ? null : (parseFloat(m[1]) / 1000) * pace
  m = /^(\d+(?:\.\d+)?)\s*km$/i.exec(s); if (m) return pace == null ? null : parseFloat(m[1]) * pace
  return null
}

const BATCH_26: Partial<Record<RuleId, Predicate>> = {
  // §110 (§1): a non-beginner plan long enough to carry quality, with build or peak weeks, has some quality in them,
  // when the week can hold it. 🔴 C1: "beginner" is the RUNNER's level, not the plan's label for it.
  'INV-PLAN-QUALITY-NOT-ZERO': (plan, ctx) => {
    const { input } = ctx
    const n = plan.weeks.filter(w => w.n >= 1 && (w.phase === 'build' || w.phase === 'peak')).flatMap(w => Object.values(w.sessions ?? {})).filter(s => s?.type === 'quality').length
    const bp = plan.weeks.some(w => w.phase === 'build' || w.phase === 'peak')
    const long = plan.weeks.filter(w => w.n >= 1).length >= GENERATION_CONFIG.QUALITY_FLOOR_MIN_PLAN_WEEKS
    const beginner = levelIntensity(ctx) === 'beginner'
    return !beginner && bp && long && n === 0 && geometryHoldsQuality(plan, input) ? [{ rule_id: 'INV-PLAN-QUALITY-NOT-ZERO', week: PLAN, day: null, detail: 'no quality' }] : []
  },

  // §110 Am. 2, §22: a time-goal plan that can carry quality prescribes at least one quality session.
  // 🔴 C1: the goal is the RUNNER's, normalised (`profile.race.goal`). `validatePlan` read the plan's own
  // stored request first, which is the plan describing the request it was built from — and it reads it RAW,
  // where every neighbouring rule reads it normalised, so a time target with no time was scoped in here and
  // out everywhere else: one goal, two answers.
  'INV-PLAN-TIME-TARGET-QUALITY-FLOOR': (plan, { input, profile }) => {
    if (profile.race.goal !== 'time_target') return []
    const bp = plan.weeks.some(w => w.phase === 'build' || w.phase === 'peak')
    const long = plan.weeks.filter(w => w.n >= 1).length >= GENERATION_CONFIG.QUALITY_FLOOR_MIN_PLAN_WEEKS
    const n = plan.weeks.filter(w => w.n >= 1).flatMap(w => Object.values(w.sessions ?? {})).filter(s => s?.type === 'quality').length
    const carry = plan.weeks.some(w => (w.weekly_km ?? 0) >= GENERATION_CONFIG.BEGINNER_QUALITY_MIN_WEEKLY_KM)
    return bp && long && carry && n === 0 && geometryHoldsQuality(plan, input) ? [{ rule_id: 'INV-PLAN-TIME-TARGET-QUALITY-FLOOR', week: PLAN, day: null, detail: 'no quality on a time goal' }] : []
  },

  // §16, §40b: an effort-governed session's duration holds its closed work plus the universal warm-up and cool-down.
  'INV-PLAN-EFFORT-GOVERNED-DURATION-LOWER-BOUND': plan => {
    const tol = GENERATION_CONFIG.MAIN_SET_ORDERING_TOLERANCE_MINS
    return plan.weeks.flatMap(w => daysOf(w).flatMap(({ day, session: s }) => {
      if (!s?.catalogue_id || s.duration_mins == null) return []
      const row = V1_SESSION_CATALOGUE.find(r => r.id === s.catalogue_id)
      if (!row || !isEffortGovernedRow(row)) return []
      const ds = s.derived_set as { blocks?: { repeat?: number; steps?: { length?: string; pace?: string | null }[] }[] } | undefined
      if (!ds?.blocks?.length) return []
      const pace = parsePaceMidpoint(ds.blocks.flatMap(b => b.steps ?? []).find(x => x.pace)?.pace ?? '')
      const closed = ds.blocks.reduce((t, b) => t + (typeof b.repeat === 'number' ? b.repeat : 1)
        * (b.steps ?? []).reduce((a, st) => a + (typeof st.length === 'string' ? (closedMins(st.length, pace, b.steps ?? []) ?? 0) : 0), 0), 0)
      if (!(closed > 0)) return []
      return s.duration_mins < totalForMainSet(closed) - tol ? [{ rule_id: 'INV-PLAN-EFFORT-GOVERNED-DURATION-LOWER-BOUND' as RuleId, week: w.n, day, detail: `${s.duration_mins} min under ${totalForMainSet(closed).toFixed(0)}` }] : []
    }))
  },
}
Object.assign(PREDICATES, BATCH_26)

const BATCH_27: Partial<Record<RuleId, Predicate>> = {
  // §47: two consecutive peak weeks do not both carry a peak-level long run (at least the alternation share of the
  // peak long run, with race-pace work or on a time-target plan), except once for an eligible runner. ⚠️ A long run
  // with no segment stamp is read by its LABEL (legacy plans), as validatePlan reads it: raised, a label read.
  // §47 Am. 4 part 2 (2026-11-20): every distance the producer governs, and a time-target long run is peak-level whether or
  // not it carries race pace.
  'INV-PLAN-PEAK-LR-ALTERNATION': (plan, { input, profile }) => {
    const dk = raceDistanceKey(input.race_distance_km)
    if (dk === '50K' || dk === '100K') return []   // road distances: the board measured 5K–marathon
    const peak = plan.weeks.filter(w => w.phase === 'peak' && w.type !== 'deload')
    if (peak.length < 2) return []
    const lrOf = (w: Week) => Object.values(w.sessions ?? {}).find(s => !!s && isLongRun(s))
    const max = Math.max(...peak.map(w => sessionKmSelfPaced(lrOf(w)) ?? 0))
    const threshold = (GENERATION_CONFIG.PEAK_LR_ALTERNATION_THRESHOLD_PCT / 100) * max
    const level = (w: Week) => {
      const lr = lrOf(w)
      const km = lr ? sessionKmSelfPaced(lr) : null
      if (!lr || km == null || km + 0.01 < threshold) return false
      // 🔴 ADR027-B3-STRICT-01 / sitting B15 — THE LABEL ARM IS DROPPED. A long run counted as
      // "peak-level" if its LABEL happened to contain "pace", " mp", "mp…" or "hm-pace", which is
      // D-17's forbidden shape: the enricher is allowed to rewrite a display string, so the same
      // plan could change verdict after enrichment without one session changing. The board
      // measured the arm unnecessary (M8: **0 live plans need it**) and ruled: drop it. The
      // stamped `lr_segment_pace` is the structural signal and is now the only one.
      return !!lr.lr_segment_pace || profile.race.goal === 'time_target'
    }
    const eligible = input.hard_session_relationship === 'love' && (input.injury_history ?? []).length === 0 && input.training_age === '5yr+'
    let used = false
    const out: Raw[] = []
    // §9's long-run floor binds the step-back: a long run already at it has nowhere to step back to (the producer's
    // reclamp raises the step-back to the same floor). Measured on the CI sweep after §47 Am. 4 part 2 reached 5K:
    // 17 findings, every one a pair at the 5 km floor ("5 and 5 km", "4.85 and 5.33 km").
    const floorKm = floors(input.longest_recent_run_km).long + GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM
    for (let i = 1; i < peak.length; i++) {
      if (!(level(peak[i - 1]) && level(peak[i]))) continue
      if ((sessionKmSelfPaced(lrOf(peak[i - 1])!) ?? Infinity) <= floorKm) continue
      if (eligible && !used) { used = true; continue }
      out.push({ rule_id: 'INV-PLAN-PEAK-LR-ALTERNATION', week: peak[i].n, day: null, detail: `two peak-level long runs in a row: ${r2(sessionKmSelfPaced(lrOf(peak[i - 1])!) ?? 0)} and ${r2(sessionKmSelfPaced(lrOf(peak[i])!) ?? 0)} km` })
    }
    return out
  },

  // §78, §33: a time trial's notes say it is a measurement and to log the result; a VO2 or goal-pace quality session
  // carries no aerobic cue; a goal-paced work step is not told it is threshold work. ⚠️ VO2 and goal pace are detected
  // from the LABEL here, as validatePlan does: raised, a label read.
  'INV-PLAN-COACH-NOTES-MATCH-INTENT': plan => plan.weeks.filter(governed).flatMap(w => {
    const out: Raw[] = []
    const placed = running(w)
    for (const { day, session: s } of placed) {
      if (!isTimeTrial(s)) continue
      const notes = (s.coach_notes ?? []).join(' ').toLowerCase()
      if (!/measurement/.test(notes) || !/log the (result|time)/.test(notes)) out.push({ rule_id: 'INV-PLAN-COACH-NOTES-MATCH-INTENT', week: w.n, day, detail: 'time trial lost its instruction' })
    }
    for (const { day, session: s } of placed) {
      if (s.type !== 'quality') continue
      const notes = (s.coach_notes ?? []).join(' ').toLowerCase()
      // 🔴 ADR027-B3-STRICT-01 / sitting B13 — WHAT THE SESSION IS, DECIDED STRUCTURALLY.
      // `validatePlan` decided "this is hard work, so an aerobic cue is wrong on it" from the
      // LABEL: `vo2max`, `vo2 max`, `-pace `, `mp `, `mp.`. That is D-17's forbidden shape twice
      // over — the enricher is allowed to rewrite a display string, so the same session could gain
      // or lose this check on copy nobody changed — and the substrings are brittle in their own
      // right: `'mp '` matches "tempo " nowhere but `'-pace '` needs a trailing space the
      // enricher may not keep. The board: *"Decide VO2 and goal pace structurally
      // (`classifyStimulus`, `workClassFor`), per INV-CLASS."*
      //
      // ⚠️ BOTH OWNERS, BECAUSE THEY ANSWER DIFFERENT QUESTIONS. `classifyStimulus` reads the
      // stamped `stimulus` first and names the training effect; `workClassFor` reads the catalogue
      // row's category through `catalogue_id` and names what kind of work it is. A goal-paced
      // session is reachable through either depending on which the producer stamped, and the third
      // loop below already routes through `classifyStimulus` — this one was the outlier.
      //
      // ⚠️ Each owner falls back to the label when nothing is stamped, which is the legacy path
      // ADR-018 kept deliberately. Routing through them is still the fix: the fallback lives in
      // one place that evolves with the catalogue, instead of five substrings here.
      const stim = classifyStimulus(s)
      const hard = stim === 'vo2max' || stim === 'race_pace' || workClassFor(s) === 'race_specific'
      if (!hard) continue
      for (const phrase of ['boring is the point', 'if it feels productive']) {
        if (notes.includes(phrase)) out.push({ rule_id: 'INV-PLAN-COACH-NOTES-MATCH-INTENT', week: w.n, day, detail: `aerobic cue "${phrase}"` })
      }
    }
    for (const { day, session: s } of placed) {
      if (classifyStimulus(s) !== 'race_pace' || !s.derived_set) continue
      if (s.derived_set.blocks.flatMap(b => b.steps).some(st => st.role === 'work' && st.note && /threshold|not a race pace/i.test(st.note)))
        out.push({ rule_id: 'INV-PLAN-COACH-NOTES-MATCH-INTENT', week: w.n, day, detail: 'goal-paced step called threshold' })
    }
    return out
  }),
}
Object.assign(PREDICATES, BATCH_27)

/** ADR-027 B3 D2 — "the ramp reads the existing constant" (Coaching Board 2026-11-22). It was a bare
 *  `1.10` beside a `FOUNDATION_WEEKLY_INCREASE_PCT` of 10 that said the same thing, so the two could
 *  move apart; now there is one number. Value unchanged: 1 + 10/100. */
const FOUNDATION_WEEK_TO_WEEK_CEILING = 1 + GENERATION_CONFIG.FOUNDATION_WEEKLY_INCREASE_PCT / 100

/** A row whose paced work (easy steps aside) is all CV-anchored. */
function rowIsCvAnchored(id: string): boolean {
  const row = V1_SESSION_CATALOGUE.find(r => r.id === id)
  if (!row || !isV2Structure(row.main_set_structure)) return false
  const parsed = StructureV2Schema.safeParse(row.main_set_structure)
  if (!parsed.success) return false
  const anchors = new Set(parsed.data.blocks.flatMap(b => b.steps).filter(st => st.role === 'work' && st.target.kind === 'pace')
    .map(st => (st.target as { anchor: string }).anchor).filter(a => a !== 'E'))
  return anchors.size > 0 && Array.from(anchors).every(a => a === 'CV')
}

const BATCH_28: Partial<Record<RuleId, Predicate>> = {
  // §57, §92: a foundation week holds no hard effort or race, no strides unless the readiness gate passed (and never
  // with injury history), stays within the stated volume plus FOUNDATION_WEEKLY_INCREASE_PCT, keeps its longest run
  // under FOUNDATION_LONG_RUN_MAX_PCT of the week (three runs or more), and ramps week to week by at most the literal.
  'INV-PLAN-FOUNDATION-BLOCK': (plan, { input }) => {
    const fws = plan.weeks.filter(w => w.phase === 'foundation')
    const out: Raw[] = []
    const R = 'INV-PLAN-FOUNDATION-BLOCK' as RuleId
    for (const fw of fws) {
      for (const { day, session: s } of daysOf(fw)) {
        if (!s) continue
        if (isHardEffort(s) || s.type === 'race') out.push({ rule_id: R, week: fw.n, day, detail: `forbidden ${s.type}` })
        const notes = Array.isArray(s.coach_notes) ? s.coach_notes.join(' ') : String(s.coach_notes ?? '')
        if (/strides/i.test(notes)) {
          if (!plan.meta.early_quality_onset) out.push({ rule_id: R, week: fw.n, day, detail: 'strides without the readiness gate' })
          if ((input.injury_history ?? []).length > 0) out.push({ rule_id: R, week: fw.n, day, detail: 'strides with injury history' })
        }
      }
      const stated = input.current_weekly_km ?? 0
      const ceiling = stated * (1 + GENERATION_CONFIG.FOUNDATION_WEEKLY_INCREASE_PCT / 100)
      if (stated > 0 && fw.weekly_km > ceiling + 0.01) out.push({ rule_id: R, week: fw.n, day: null, detail: vs('over the stated-volume ceiling', fw.weekly_km, ceiling) })
      const runs = Object.values(fw.sessions ?? {}).filter(s => s && s.type !== 'rest' && s.type !== 'cross-train').map(s => sessionKmSelfPaced(s) ?? 0)
      const cap = fw.weekly_km * (GENERATION_CONFIG.FOUNDATION_LONG_RUN_MAX_PCT / 100)
      if (runs.length >= 3 && fw.weekly_km > 0 && Math.max(0, ...runs) > cap + 0.01) out.push({ rule_id: R, week: fw.n, day: null, detail: vs('long run over its share', Math.max(0, ...runs), cap) })
    }
    for (let i = 1; i < fws.length; i++) {
      const prev = fws[i - 1], curr = fws[i]
      const dl = (w: Week) => w.type === 'deload' || w.badge === 'deload'
      if (dl(curr) || dl(prev) || !(prev.weekly_km > 0)) continue
      if (curr.weekly_km > prev.weekly_km * FOUNDATION_WEEK_TO_WEEK_CEILING + 0.01) out.push({ rule_id: R, week: curr.n, day: null, detail: vs('ramps over the week-to-week ceiling', curr.weekly_km, prev.weekly_km * FOUNDATION_WEEK_TO_WEEK_CEILING) })
    }
    return out
  },

  // §22: in the second half's build and peak, at least half the non-VO2, non-CV quality sessions run within 5% of goal
  // pace, on a time-goal plan whose goal pace is not withheld.
  'INV-PLAN-RACE-SPECIFIC-EXPOSURE-RATIO': (plan, { profile }) => {
    if (profile.race.goal !== 'time_target' || plan.meta.goal_pace_withheld != null || !plan.meta.goal_pace_per_km) return []
    const goal = parsePaceMidpoint(plan.meta.goal_pace_per_km)
    if (goal == null) return []
    const main = plan.weeks.filter(w => w.n > 0)
    const half = Math.ceil((main.length || plan.weeks.length) / 2)
    let total = 0, atGoal = 0
    for (const w of plan.weeks) {
      if (w.n < half || (w.phase !== 'build' && w.phase !== 'peak') || w.type === 'deload') continue
      for (const s of Object.values(w.sessions ?? {})) {
        if (!s || s.type !== 'quality' || isVo2maxSession(s, V1_SESSION_CATALOGUE) || (s.catalogue_id && rowIsCvAnchored(s.catalogue_id))) continue
        total++
        const mid = s.pace_target ? parsePaceMidpoint(s.pace_target) : null
        if (mid != null && Math.abs(mid - goal) / goal <= 0.05) atGoal++
      }
    }
    return total > 0 && atGoal / total < 0.5 ? [{ rule_id: 'INV-PLAN-RACE-SPECIFIC-EXPOSURE-RATIO', week: PLAN, day: null, detail: `${atGoal} of ${total} at goal pace` }] : []
  },
}
Object.assign(PREDICATES, BATCH_28)

/** A row whose paced work (easy steps aside) runs at more than one anchor (§85 over-unders). */
function rowHasMixedWorkAnchors(id: string): boolean {
  const row = V1_SESSION_CATALOGUE.find(r => r.id === id)
  if (!row || !isV2Structure(row.main_set_structure)) return false
  const parsed = StructureV2Schema.safeParse(row.main_set_structure)
  if (!parsed.success) return false
  return new Set(parsed.data.blocks.flatMap(b => b.steps).filter(st => st.role === 'work' && st.target.kind === 'pace')
    .map(st => (st.target as { anchor: string }).anchor).filter(a => a !== 'E')).size > 1
}

const BATCH_29: Partial<Record<RuleId, Predicate>> = {
  // §22: on a time-goal plan whose goal pace is not withheld, second-half build/peak quality is goal-pace work (VO2,
  // effort-governed, mixed-anchor, CV-anchored and adaptation-displaced sessions aside); and (§5) a distance whose race
  // pace differs from interval pace has a race-specific catalogue row of its own. That second arm reads only rule data.
  'INV-PLAN-RACE-SPECIFIC-EXPOSURE': (plan, { input, profile }) => {
    const out: Raw[] = []
    const timeGoal = profile.race.goal === 'time_target'
    const expects = timeGoal && plan.meta.goal_pace_withheld == null
    const half = Math.ceil((plan.weeks.filter(w => w.n > 0).length || plan.weeks.length) / 2)
    for (const w of plan.weeks.filter(governed)) {
      if (!expects || w.n < half || (w.phase !== 'build' && w.phase !== 'peak') || w.type === 'deload') continue
      for (const { day, session: s } of running(w)) {
        if (s.type !== 'quality' || isVo2maxSession(s, V1_SESSION_CATALOGUE)) continue
        const row = s.catalogue_id ? V1_SESSION_CATALOGUE.find(r => r.id === s.catalogue_id) : undefined
        if (s.catalogue_id && (isEffortGovernedRow(row ?? null) || rowHasMixedWorkAnchors(s.catalogue_id) || rowIsCvAnchored(s.catalogue_id))) continue
        if (s.displaced_by_adaptation_window) continue
        if (classifyStimulus(s) !== 'race_pace') out.push({ rule_id: 'INV-PLAN-RACE-SPECIFIC-EXPOSURE', week: w.n, day, detail: 'second-half quality not at goal pace' })
      }
    }
    const dk = raceDistanceKey(input.race_distance_km)
    if (timeGoal && (GENERATION_CONFIG.RACE_PACE_DISTINCT_FROM_INTERVAL_PACE as readonly string[]).includes(dk)) {
      const all = Object.keys(GENERATION_CONFIG.INTENSITY_DISTRIBUTION).length
      if (!V1_SESSION_CATALOGUE.some(r => r.category === 'race_specific' && (r.distance_eligibility as readonly string[]).includes(dk) && r.distance_eligibility.length < all))
        out.push({ rule_id: 'INV-PLAN-RACE-SPECIFIC-EXPOSURE', week: PLAN, day: null, detail: `no ${dk}-specific race row` })
    }
    return out
  },
}
Object.assign(PREDICATES, BATCH_29)

/** The old checker's own Daniels inverse (pace in min/km at a fraction of VO2max), copied: it is checker code, not
 *  planner code. 🔻 The fractions its callers pass (0.855 T, 0.84 HM, 0.975 I, 0.97 discount) are literals there too. */
function danielsPace(vdot: number, fraction: number): number {
  const a = 0.000104, b = 0.182258, c = -4.60 - fraction * vdot
  const disc = b * b - 4 * a * c
  if (disc < 0) return 100
  return 1000 / ((-b + Math.sqrt(disc)) / (2 * a))
}

/** What a label claims, by word. Written here: the enricher uses validatePlan's copy. */
const labelSays = (label?: string | null) => {
  const l = (label ?? '').toLowerCase()
  return {
    vo2: l.includes('vo2max') || l.includes('vo2 max'),
    threshold: l.includes('threshold') || l.includes('tempo') || l.includes('cruise'),
    easy: l.includes('easy') || l.includes('steady') || l.includes('aerobic') || l.includes('recovery'),
  }
}

/** A rep-scaled v2 row's main set in minutes, from the row's steps and the session's reps and paces. */
function pacedRepMain(s: Session): number | null {
  const row = s.catalogue_id ? V1_SESSION_CATALOGUE.find(r => r.id === s.catalogue_id) : undefined
  if (!row || !isV2Structure(row.main_set_structure)) return null
  const parsed = StructureV2Schema.safeParse(row.main_set_structure)
  if (!parsed.success || parsed.data.sizing.scaling !== 'reps') return null
  const headline = parsePaceMidpoint(s.pace_target ?? '')
  const derived = (s.derived_set as { blocks?: { repeat?: number; steps?: { pace?: string | null }[] }[] } | undefined)?.blocks
  let total = 0
  for (let bi = 0; bi < parsed.data.blocks.length; bi++) {
    const block = parsed.data.blocks[bi]
    const repeat = typeof block.repeat === 'number' ? block.repeat : derived?.[bi]?.steps != null ? derived?.[bi]?.repeat : undefined
    if (typeof repeat !== 'number') return null
    let mins = 0
    for (let si = 0; si < block.steps.length; si++) {
      const st = block.steps[si]
      if (st.length.kind === 'duration') { mins += st.length.secs / 60; continue }
      if (st.length.kind === 'distance') {
        const p = parsePaceMidpoint(derived?.[bi]?.steps?.[si]?.pace ?? '') ?? headline
        if (p == null) return null
        mins += (st.length.m / 1000) * p
        continue
      }
      return null
    }
    total += repeat * mins
  }
  return total
}

/** ADR-027 B3 D3 — the membership is the catalogue ROW's `sized_from_steps`, not a set here. A step given as a distance is
 *  timed at the pace the card shows for it (§99 Am. 1), or at `at` (min/km): until 2027-01-01 it was skipped, and hid
 *  sessions 27 minutes short. */
function fixedShapeMain(s: Session, at?: number): number | null {
  if (!s.catalogue_id) return null
  if (!V1_SESSION_CATALOGUE.find(r => r.id === s.catalogue_id)?.sized_from_steps) return null
  const blocks = s.derived_set?.blocks
  if (!blocks?.length) return null
  let mins = 0
  for (const b of blocks) {
    let per = 0
    for (const st of b.steps) {
      const len = (st.length ?? '').trim()
      const mmss = /^(\d+):(\d{2})$/.exec(len), unit = /^(\d+(?:\.\d+)?)\s*(min|s)\b/.exec(len)
      const m = mmss ? +mmss[1] + +mmss[2] / 60 : unit ? (unit[2] === 's' ? +unit[1] / 60 : +unit[1]) : null
      const dist = /^(\d+(?:\.\d+)?)\s*(km|m)$/.exec(len)
      const pace = dist ? at ?? parsePaceMidpoint(st.pace ?? '') ?? parsePaceMidpoint(s.pace_target ?? '') : null
      const mins = m ?? (dist && pace != null ? +dist[1] / (dist[2] === 'm' ? 1000 : 1) * pace : null)
      if (mins == null) return null
      per += mins
    }
    mins += per * (b.repeat || 1)
  }
  return mins > 0 ? mins : null
}

/** §125 Am. 3-5: a time trial re-paces reps set in distance and the session keeps the minutes it was built with. True only
 *  on a plan a trial re-paced, and only while the minutes still fit the reps at the pace they were sized at: the goal
 *  pace, or the runner's own race pace at the plan's first fitness where there is no goal or generation withheld it. */
function keptItsMinutes(plan: Plan, s: Session, tol: number): boolean {
  const m = plan.meta, reach = m.goal_pace_reach
  if (!m.prior_pricing?.length && !m.recalibrations_applied?.length && reach?.declined_from_week == null) return false
  const goal = m.goal_pace_withheld && reach?.declined_from_week == null ? null : parsePaceMidpoint(m.goal_pace_per_km ?? '')
  const anchor = sizedAt(plan).anchor
  const sized = goal ?? (anchor != null && m.race_distance_km ? racePace(anchor, m.race_distance_km) : null)
  const main = sized != null ? fixedShapeMain(s, sized) : null
  return main != null && s.duration_mins != null && Math.abs(s.duration_mins - totalForMainSet(main)) <= tol
}

function continuousTempoMain(s: Session): number | null {
  if (s.catalogue_id !== 'tempo_continuous') return null
  const ds = s.derived_set as { blocks?: { repeat?: number; steps?: { length?: string }[] }[] } | undefined
  if (!ds?.blocks?.length) return null
  let total = 0
  for (const b of ds.blocks) {
    const r = typeof b.repeat === 'number' ? b.repeat : 1
    for (const st of b.steps ?? []) {
      if (typeof st.length !== 'string') return null
      const m = /^(\d+(?:\.\d+)?)\s*min$/i.exec(st.length.trim())
      if (!m) return null
      total += r * parseFloat(m[1])
    }
  }
  return total > 0 ? total : null
}

const BATCH_30: Partial<Record<RuleId, Predicate>> = {
  // §8: a structured session's duration is its main set plus the universal warm-up and cool-down, within the tolerance.
  // 🔴 C1: the progressive tempo's expected main set is keyed by the RUNNER's level, not the plan's label.
  // §99 Am. 1: reps set in distance are timed at the pace shown. §125 Am. 3-5: a warn where a time trial moved only the pace.
  'INV-PLAN-STRUCTURED-SESSION-DURATION-COHERENT': (plan, ctx) => {
    const tol = GENERATION_CONFIG.MAIN_SET_ORDERING_TOLERANCE_MINS
    const fitness = levelIntensity(ctx)
    return plan.weeks.flatMap(w => daysOf(w).flatMap(({ day, session: s }) => {
      if (!s || !s.derived_set || s.duration_mins == null) return []
      const progressive = s.catalogue_id === 'progressive_tempo' && fitness && w.phase
        ? ((GENERATION_CONFIG.PROGRESSIVE_TEMPO_MAIN_MINS as Record<string, Record<string, number>>)[fitness]?.[w.phase]
          ?? (GENERATION_CONFIG.PROGRESSIVE_TEMPO_MAIN_MINS as Record<string, Record<string, number>>)[fitness]?.build ?? null)
        : null
      const main = pacedRepMain(s) ?? progressive ?? continuousTempoMain(s) ?? fixedShapeMain(s)
      if (main == null) return []
      return Math.abs(s.duration_mins - totalForMainSet(main)) > tol ? [{ rule_id: 'INV-PLAN-STRUCTURED-SESSION-DURATION-COHERENT' as RuleId, week: w.n, day, severity: keptItsMinutes(plan, s, tol) ? 'warn' as const : 'error' as const, detail: `${s.duration_mins} min against ${totalForMainSet(main).toFixed(0)}` }] : []
    }))
  },

  // §19: a quality label's claim (VO2, threshold, easy) matches the zone and the work it prescribes, and a VO2 or
  // threshold label's pace sits near vVO2max (±5%) or T pace (±3%) for the plan's VDOT.
  'INV-PLAN-LABEL-MATCHES-PACE': plan => plan.weeks.filter(governed).flatMap(w => running(w).flatMap(({ day, session: s }) => {
    if (s.type !== 'quality') return []
    const zone = (s.zone ?? '').toLowerCase()
    if (!s.zone && (plan.meta as unknown as Record<string, unknown>).hr_derived_max == null) return []
    const says = labelSays(s.label)
    const cls = workClassFor(s, V1_SESSION_CATALOGUE)
    const vo2Work = cls !== null ? cls === 'vo2max' : zone.includes('zone 4') || zone.includes('zone 5')
    const zVo2 = zone.includes('zone 4') || zone.includes('zone 5'), zThr = zone.includes('zone 3') && !zone.includes('zone 4')
    const out: Raw[] = []
    const R = 'INV-PLAN-LABEL-MATCHES-PACE' as RuleId
    if (says.vo2 && !vo2Work) out.push({ rule_id: R, week: w.n, day, detail: 'VO2 label, not VO2 work' })
    if (says.threshold && !says.vo2 && !zThr && !zVo2) out.push({ rule_id: R, week: w.n, day, detail: 'threshold label, no threshold zone' })
    if (says.easy && !(zone.includes('zone 1') || zone.includes('zone 2'))) out.push({ rule_id: R, week: w.n, day, detail: 'easy label on a quality zone' })
    const at = pricedAt(plan, w.n)   // RECAL-CHECKER-PAST-WEEKS-01: the week's own fitness
    if (at.vdot && s.pace_target) {
      const mid = parsePaceMidpoint(s.pace_target)
      if (mid != null) {
        if (says.vo2) {
          const e = danielsPace(at.vdot, 0.975)
          // ADR-027 B3 D3 — the tolerance is the RULE's parameter; 0.975 is a Daniels fraction (D1, exempt).
          if (Math.abs(mid - e) / e > checkParam(R, 'vo2_pace_tolerance_pct') / 100) out.push({ rule_id: R, week: w.n, day, detail: vs('VO2 pace off vVO2max', mid, e) })
        } else if (says.threshold) {
          const e = danielsPace(at.anchor ?? at.vdot, 0.855)
          if (Math.abs(mid - e) / e > checkParam(R, 'threshold_pace_tolerance_pct') / 100) out.push({ rule_id: R, week: w.n, day, detail: vs('threshold pace off T', mid, e) })
        }
      }
    }
    return out
  })),

  // §85: an over-under's mean pace sits 0–3% faster than T pace.
  'INV-PLAN-OVER-UNDER-MEAN-NEAR-THRESHOLD': plan => plan.weeks.filter(governed).flatMap(w => running(w).flatMap(({ day, session: s }) => {
    const at = pricedAt(plan, w.n)   // RECAL-CHECKER-PAST-WEEKS-01: the week's own fitness
    if (s.catalogue_id !== 'tempo_over_under' || !at.vdot || !s.pace_target) return []
    const mid = parsePaceMidpoint(s.pace_target)
    if (mid == null) return []
    const t = danielsPace(at.anchor ?? at.vdot, 0.855)
    const d = ((t - mid) / t) * 100
    // ADR-027 B3 D3 — §85's own band, named. Signed, never absolute: a mean SLOWER than threshold is
    // not an over-under, it is a tempo run with a different name.
    const lo = checkParam('INV-PLAN-OVER-UNDER-MEAN-NEAR-THRESHOLD', 'faster_than_t_min_pct')
    const hi = checkParam('INV-PLAN-OVER-UNDER-MEAN-NEAR-THRESHOLD', 'faster_than_t_max_pct')
    return d < lo || d > hi ? [{ rule_id: 'INV-PLAN-OVER-UNDER-MEAN-NEAR-THRESHOLD' as RuleId, week: w.n, day, detail: `${d.toFixed(1)}% from T` }] : []
  })),

  // §24b: on a 5K/10K time goal, a peak long run within two weeks of the taper carries no segment faster than HM pace.
  'INV-PLAN-5K10K-LR-PACE-CAP': (plan, { input, profile }) => {
    const dk = raceDistanceKey(input.race_distance_km)
    if (profile.race.goal !== 'time_target' || (dk !== '5K' && dk !== '10K') || !plan.meta.vdot) return []
    const taper = plan.weeks.find(w => w.phase === 'taper')
    return plan.weeks.flatMap(w => {
      if (w.phase !== 'peak' || w.type === 'deload' || (taper ? taper.n - w.n : 999) > 2) return []
      // RECAL-CHECKER-PAST-WEEKS-01: the week's own fitness. A week priced from the level table has no VDOT to cap at.
      const vdot = pricedAt(plan, w.n).vdot
      if (!vdot) return []
      // ADR-027 B3 D2 — the VDOT discount is named; the 0.84 beside it is Daniels' HM fraction (D1, exempt).
      const ceiling = danielsPace(vdot * checkParam('INV-PLAN-5K10K-LR-PACE-CAP', 'vdot_discount'), 0.84)
      return daysOf(w).flatMap(({ day, session: s }) => {
        if (!s || !isLongRun(s) || !s.lr_segment_pace) return []
        const seg = parsePaceMidpoint(s.lr_segment_pace)
        return seg != null && seg < ceiling - 0.05 ? [{ rule_id: 'INV-PLAN-5K10K-LR-PACE-CAP' as RuleId, week: w.n, day, detail: `segment ${s.lr_segment_pace}` }] : []
      })
    })
  },
}
Object.assign(PREDICATES, BATCH_30)

/** ADR-027 B3 D2 — §30's RPE ceiling, named in `CHECK_PARAMS`. Its MINUTES half was already
 *  `GENERATION_CONFIG.RACE_WEEK_SHAKEOUT_MAX_MINS`; the RPE half is the asymmetry the sitting caught. */
const RACE_WEEK_SHAKEOUT_MAX_RPE = checkParam('INV-PLAN-RACE-WEEK-SHAKEOUT-CAP', 'max_rpe')
/** ADR-027 B3 D3 — §88's two memberships, read from the ROW so this and `invariants.ts` cannot drift. */
const isContinuousVo2Row = (id?: string | null) =>
  !!id && !!V1_SESSION_CATALOGUE.find(r => r.id === id)?.continuous_vo2
const isRunFloatRow = (id?: string | null) =>
  !!id && !!V1_SESSION_CATALOGUE.find(r => r.id === id)?.float_is_run

const BATCH_31: Partial<Record<RuleId, Predicate>> = {
  // §30: the race-week shakeout stays under RACE_WEEK_SHAKEOUT_MAX_MINS and an easy RPE. Race week is the plan's
  // highest-numbered week.
  'INV-PLAN-RACE-WEEK-SHAKEOUT-CAP': plan => {
    const last = Math.max(0, ...plan.weeks.map(w => w.n))
    const rw = plan.weeks.find(w => w.n === last)
    if (!rw) return []
    return daysOf(rw).flatMap(({ day, session: s }) => {
      if (!s || !isShakeout(s)) return []
      const out: Raw[] = []
      if (s.duration_mins != null && s.duration_mins > GENERATION_CONFIG.RACE_WEEK_SHAKEOUT_MAX_MINS) out.push({ rule_id: 'INV-PLAN-RACE-WEEK-SHAKEOUT-CAP', week: rw.n, day, detail: vs('shakeout over its minutes', s.duration_mins, GENERATION_CONFIG.RACE_WEEK_SHAKEOUT_MAX_MINS) })
      if (s.rpe_target != null && s.rpe_target > RACE_WEEK_SHAKEOUT_MAX_RPE) out.push({ rule_id: 'INV-PLAN-RACE-WEEK-SHAKEOUT-CAP', week: rw.n, day, detail: vs('shakeout over its RPE', s.rpe_target, RACE_WEEK_SHAKEOUT_MAX_RPE) })
      return out
    })
  },

  // §88: a fast-float VO2max session has a float step, prescribed as a ceiling, and run where the row says run.
  'INV-PLAN-VO2MAX-FLOAT-IS-A-CEILING': plan => plan.weeks.flatMap(w => daysOf(w).flatMap(({ day, session: s }) => {
    if (!s?.derived_set || !isContinuousVo2Row(s.catalogue_id)) return []
    const float = s.derived_set.blocks.flatMap(b => b.steps ?? []).find(st => st.role === 'recovery')
    if (!float) return [{ rule_id: 'INV-PLAN-VO2MAX-FLOAT-IS-A-CEILING' as RuleId, week: w.n, day, detail: 'no float step' }]
    const out: Raw[] = []
    if (float.pace_mode !== 'ceiling') out.push({ rule_id: 'INV-PLAN-VO2MAX-FLOAT-IS-A-CEILING', week: w.n, day, detail: 'float not a ceiling' })
    if (isRunFloatRow(s.catalogue_id) && float.modality !== 'run') out.push({ rule_id: 'INV-PLAN-VO2MAX-FLOAT-IS-A-CEILING', week: w.n, day, detail: 'float not run' })
    return out
  })),
}
Object.assign(PREDICATES, BATCH_31)

// Batch 32 — the rules that work a pace or an HR band out, now on the checker's OWN maths (./formulas.ts).
/**
 * §120 Am. 2's trial clause (RECAL-GOAL-REACH-DECLINE-01, Coaching Board 2026-12-19): under a withholding a trial applied
 * (`goal_pace_reach.from_week`), the runner's own race pace stands where the goal pace stood, in the weeks the trial
 * governs. The one owner of WHICH weeks and AT WHICH fitness, read by every rule that admits goal-paced work, so they
 * cannot disagree. Empty everywhere else, so a generated plan, and every week before the first trial, is judged as before.
 *
 * From `from_week` on, the work is priced at the fitness the decision RECORD names: a later trial that leaves the runner
 * inside the line re-prices none of it (ruling 4) while `vdot_training_anchor` moves on. Between the first decline
 * (`declined_from_week`) and `from_week` a week keeps whichever trial last priced it, which the plan does not record per
 * week, so every fitness recorded since the decline is a candidate.
 */
function trialFitnesses(plan: Plan, weekN: number): { vdot: number; anchor: number }[] {
  const reach = plan.meta.goal_pace_reach
  // Only a plan a trial DECLINED (code review): `from_week` alone is also written when a trial re-records a plan
  // generation withheld, and that plan must still carry no race-pace session at all.
  if (!plan.meta.goal_pace_withheld || reach?.from_week == null || reach.declined_from_week == null || (reach.kept_weeks ?? []).includes(weekN)) return []
  const prior = plan.meta.prior_pricing ?? []
  const fit = (vdot: unknown, anchor: unknown) => typeof vdot === 'number' && typeof anchor === 'number' ? [{ vdot, anchor }] : []
  const current = fit(plan.meta.vdot, plan.meta.vdot_training_anchor)
  const all = [...current, ...prior.flatMap(p => fit(p.vdot, p.vdot_training_anchor))]
  const known = (v: number) => all.find(k => Math.abs(Math.round(k.anchor * 100) / 100 - v) < 0.006)
  if (weekN >= reach.from_week) return [known(reach.vdot) ?? { vdot: reach.vdot, anchor: reach.vdot }]
  if (weekN < reach.declined_from_week) return []
  // `declined_vdots` names every fitness a decline priced at, which a plan with no `prior_pricing` has nowhere else.
  const declined = (reach.declined_vdots ?? []).map(v => known(v) ?? { vdot: v, anchor: v })
  return [...prior.filter(p => p.until_week >= reach.declined_from_week!).flatMap(p => fit(p.vdot, p.vdot_training_anchor)), ...current, ...declined]
}
/** The runner's own race paces (min/km) a trial-governed week may be priced at. */
function trialRacePaces(plan: Plan, weekN: number): number[] {
  const km = plan.meta.race_distance_km
  return typeof km === 'number' && km > 0 ? trialFitnesses(plan, weekN).map(f => racePace(f.anchor, km)) : []
}
/** The candidate fitness whose race pace is nearest `mid`, for a rule that judges one session against one fitness. */
function trialFitnessNear(plan: Plan, weekN: number, mid: number | null): { vdot: number; anchor: number } | null {
  const km = plan.meta.race_distance_km, fs = trialFitnesses(plan, weekN)
  if (!fs.length || mid == null || typeof km !== 'number' || km <= 0) return fs[0] ?? null
  return fs.reduce((a, b) => Math.abs(racePace(b.anchor, km) - mid) < Math.abs(racePace(a.anchor, km) - mid) ? b : a)
}

const BATCH_32: Partial<Record<RuleId, Predicate>> = {
  // §120 Am. 2, §22, §25: goal pace is withheld exactly when the goal sits past the stretch line from the runner's race
  // fitness, never without a benchmark or a recorded decision; once withheld, no session rehearses it, a race-pace long
  // run finishes at current race pace, race day opens at race fitness and never cites goal pace, and the gap is named.
  'INV-PLAN-GOAL-PACE-REACHABLE': (plan, { input, profile }) => {
    const out: Raw[] = []
    const push = (detail: string, week = 0) => out.push({ rule_id: 'INV-PLAN-GOAL-PACE-REACHABLE', week, day: null, detail })
    const withheld = plan.meta.goal_pace_withheld, reach = plan.meta.goal_pace_reach
    const goal = plan.meta.goal_pace_per_km ? parsePaceMidpoint(plan.meta.goal_pace_per_km) : null
    const line = GENERATION_CONFIG.GOAL_PACE_MAX_STRETCH_PCT, tol = GENERATION_CONFIG.INTENSITY_ORDERING_TOLERANCE_PCT
    const km = input.race_distance_km
    if (reach && profile.race.goal === 'time_target' && goal != null && km > 0) {
      if (!input.benchmark) push('a decision with no benchmark')
      const gap = (1 - goal / racePace(reach.vdot, km)) * 100
      if (!withheld && gap > line + tol) push(vs('not withheld past the line', gap, line))
      else if (withheld && gap < line - tol) push(vs('withheld inside the line', gap, line))
    } else if (withheld && !reach && withheld.basis !== 'estimated') push('withheld with no decision record')
    // §120 Am. 4 — an ESTIMATED withholding is decided against the plan's CV, and `INV-PLAN-UNBENCHMARKED-GOAL-BOUNDED`
    // owns that decision both ways AND its no-rehearsal half, so this rule judges only that the withholding is explained
    // (code review 2026-12-10: judging the rehearsal here too reported one session twice, under two codes).
    if (!withheld) return out
    const rehearse = GENERATION_CONFIG.GOAL_PACE_REHEARSAL_TOLERANCE_PCT / 100
    const from = reach?.from_week ?? -Infinity, kept = new Set(reach?.kept_weeks ?? [])
    const live = (w: Week) => w.n >= from && !kept.has(w.n)
    // §120 Am. 2's trial clause (RECAL-GOAL-REACH-DECLINE-01, Coaching Board 2026-12-19): under a withholding a trial
    // applied (`from_week`), a race-pace session passes when it is priced at the runner's own race pace at the record's
    // VDOT, and no step of it is still near the goal. Generation's withholding still admits no race-pace session at all.
    // A step near the goal is still allowed when it IS one of the runner's own bands at a candidate fitness (an own
    // threshold that happens to sit within 3% of a marathon goal): that is the runner's work, not the goal rehearsed.
    const ownPriced = (s: Session, weekN: number): boolean => {
      const own = trialRacePaces(plan, weekN)
      if (!own.length) return false
      const bands = trialFitnesses(plan, weekN).flatMap(f => Object.values(anchorBands(f.anchor, f.vdot)).map(parsePaceMidpoint))
        .filter((x): x is number => x != null)
      const derived = (s.derived_set?.blocks ?? []).flatMap(b => b.steps ?? []).map(st => ({ role: st.role, m: st.pace ? parsePaceMidpoint(st.pace) : null }))
      // A session with no derived set (built before ADR-019) states its work in its header only.
      const steps = derived.length ? derived : [{ role: 'work' as const, m: s.pace_target ? parsePaceMidpoint(s.pace_target) : null }]
      return steps.some(st => st.role === 'work' && st.m != null && own.some(o => Math.abs(st.m! - o) / o <= rehearse))
        && !steps.some(st => st.m != null && goal != null && Math.abs(st.m - goal) / goal <= rehearse && !bands.some(b => Math.abs(st.m! - b) / b <= 0.01))
    }
    if (withheld.basis !== 'estimated') for (const w of plan.weeks) for (const [, s] of Object.entries(w.sessions ?? {})) {
      if (!s || !live(w)) continue
      const m = s.lr_segment_pace ? parsePaceMidpoint(s.lr_segment_pace) : null
      if ((s.stimulus === 'race_pace' && !ownPriced(s, w.n)) || (m != null && goal != null && m <= goal * (1 + rehearse))) push(m != null && goal != null ? vs('still rehearses goal pace', m, goal) : 'still rehearses goal pace: race-pace session', w.n)
    }
    if (reach && goal != null) {
      const rp = racePace(reach.vdot, km)
      for (const w of plan.weeks) for (const s of Object.values(w.sessions ?? {})) {
        if (!s || !live(w) || (s.catalogue_id !== 'mp_long_run' && s.catalogue_id !== 'hm_pace_long_run')) continue
        const seg = s.lr_segment_pace ? parsePaceMidpoint(s.lr_segment_pace) : null
        if (seg == null || Math.abs(seg - rp) / rp > rehearse) push(seg == null ? 'long-run finish off race pace: no segment pace' : vs('long-run finish off race pace', seg, rp), w.n)
      }
    }
    const latest = typeof plan.meta.vdot_training_anchor === 'number' ? plan.meta.vdot_training_anchor : reach?.vdot
    for (const w of plan.weeks) for (const s of Object.values(w.sessions ?? {})) {
      if (!s || s.type !== 'race' || !reach?.race_day || !live(w)) continue
      const notes = (s.coach_notes ?? []).filter((n): n is string => !!n)
      const opening = s.race_opening_pace ? parsePaceMidpoint(s.race_opening_pace) : null
      const rp = latest != null && s.distance_km ? racePace(latest, s.distance_km) : null
      const beats = rp != null && goal != null && rp <= goal
      // ONE finding per session (as the old checker raises), naming every cause with its own measure, so a quoted goal
      // pace cannot hide how far off the opening is and a worsening of any cause changes the fingerprint (code review).
      const causes: string[] = []
      if (notes.some(n => !!n && quotesGoalPace(n, plan.meta.goal_pace_per_km))) causes.push('note quotes goal pace')
      if (opening == null) causes.push('no opening pace')
      else if (rp == null) causes.push('no race pace')
      else if (beats ? opening < goal! * (1 - rehearse) : Math.abs(opening - rp) / rp > rehearse) causes.push(`${r2(opening)} vs ${r2(beats ? goal! : rp)}`)
      if (causes.length) push(`race day opening: ${causes.join('; ')}`, w.n)
    }
    const estimated = withheld.basis === 'estimated'
    if (!explainsWithholding(plan.meta.difficulty_note, withheld.basis)) push(estimated ? 'the withholding not explained' : 'the gap not named')
    return out
  },

  // §120 Am. 4: on an unbenchmarked time-target plan, goal pace is withheld exactly when it is faster than the plan's own
  // CV pace (less `RACE_PACE_ANCHOR_MAX_OVER_CV_PCT`), and once withheld no step is still priced at that goal pace.
  // Both directions, and a missing record on such a plan is itself a finding.
  'INV-PLAN-UNBENCHMARKED-GOAL-BOUNDED': (plan, { input, profile }) => {
    const out: Raw[] = []
    const push = (detail: string, week = 0) => out.push({ rule_id: 'INV-PLAN-UNBENCHMARKED-GOAL-BOUNDED', week, day: null, detail })
    if (profile.race.goal !== 'time_target' || input.benchmark || plan.meta.vdot != null || plan.meta.goal_pace_reach) return []
    const goal = plan.meta.goal_pace_per_km ? parsePaceMidpoint(plan.meta.goal_pace_per_km) : null
    if (goal == null) return []
    const est = plan.meta.goal_pace_estimate, withheld = plan.meta.goal_pace_withheld
    // ABSENCE IS A PLAN BUILT BEFORE THE AMENDMENT, as `goal_pace_reach` is for Am. 2: judged by nothing, never flagged
    // (code review 2026-12-10: the first cut failed every stored unbenchmarked time-target plan for a field it predates).
    // The producer's stamp is held by `goalPaceUnbenchmarked.test.ts` instead.
    if (!est) return out
    const floor = est.cv_min_per_km * (1 - GENERATION_CONFIG.RACE_PACE_ANCHOR_MAX_OVER_CV_PCT / 100)
    const past = goal < floor
    if (past && withheld?.basis !== 'estimated') push(vs('goal past the plan CV, not withheld', goal, floor))
    else if (!past && withheld?.basis === 'estimated') push(vs('withheld inside the plan CV', goal, floor))
    if (withheld?.basis !== 'estimated') return out
    // Goal-paced is read STRUCTURALLY (the race-pace stimulus, or a long-run segment at the goal), never by a pace
    // sitting near the goal: an interval session at I-pace can be within tolerance of an ambitious goal (code review of
    // the first cut: 16 false findings on 5K/10K VO2 fixtures).
    const tol = GENERATION_CONFIG.GOAL_PACE_REHEARSAL_TOLERANCE_PCT / 100
    for (const w of plan.weeks) for (const s of Object.values(w.sessions ?? {})) {
      if (!s) continue
      if (s.stimulus === 'race_pace') push('goal pace still prescribed past the plan CV: race-pace session', w.n)
      if (s.type === 'race' && (s.coach_notes ?? []).some(n => !!n && quotesGoalPace(n, plan.meta.goal_pace_per_km))) push('race day opens at the withheld goal pace', w.n)
      const seg = s.lr_segment_pace ? parsePaceMidpoint(s.lr_segment_pace) : null
      if (seg != null && seg < floor && Math.abs(seg - goal) / goal <= tol) push(vs('goal pace still prescribed past the plan CV', seg, floor), w.n)
    }
    return out
  },

  // §83 Am.: goal-paced work carries the zone its pace sits in: closer to interval than to threshold pace is interval
  // effort (a 1% margin either side of the midpoint). Second-half rules' block: quality, weeks 1+, race-pace stimulus.
  'INV-PLAN-PACE-ZONE-COHERENT': plan => {
    // RECAL-CHECKER-PAST-WEEKS-01: each week at the fitness it was priced at.
    const midAt = (n: number, paceMid: number | null): number | null => {
      // §120 Am. 2's trial clause: race-pace work a trial re-priced is judged at the fitness it was priced at.
      const at = trialFitnessNear(plan, n, paceMid) ?? pricedAt(plan, n)
      if (at.vdot == null || at.anchor == null) return null
      const g = paceGuide(at.anchor, at.vdot)
      return (g.threshold + g.interval) / 2
    }
    return plan.weeks.filter(w => w.n >= 1).flatMap(w => qualityOf(w).flatMap(({ day, s }) => {
      if (classifyStimulus(s) !== 'race_pace' || !s.pace_target) return []
      const goal = parsePaceMidpoint(s.pace_target)
      const mid = midAt(w.n, goal)
      if (mid == null || goal == null || Math.abs(goal - mid) / mid <= 0.01) return []
      const zone = String(s.zone ?? '')
      return (goal < mid) !== (zone.includes('4') || zone.includes('5')) ? [{ rule_id: 'INV-PLAN-PACE-ZONE-COHERENT' as RuleId, week: w.n, day, detail: 'zone against the pace' }] : []
    }))
  },

  // §84 (Am. 2): a quality session carries a zone when one can be derived; a note naming a zone names the session's
  // own; and the zone label names exactly the zones its HR target overlaps.
  'INV-PLAN-DISPLAY-ZONE-MATCHES-WORK': (plan, { input }) => plan.weeks.filter(governed).flatMap(w => {
    const out: Raw[] = []
    const R = 'INV-PLAN-DISPLAY-ZONE-MATCHES-WORK' as RuleId
    const derivable = (plan.meta as unknown as Record<string, unknown>).hr_derived_max != null
    for (const { day, session: s } of running(w)) {
      const key = zonesIn(s.zone).join('-')
      if (derivable && s.type === 'quality' && !key) { out.push({ rule_id: R, week: w.n, day, detail: 'no zone' }); continue }
      if (!key) continue
      const mentions = Array.from((s.coach_notes ?? []).join(' ').matchAll(/zone\s*[1-5](?:\s*[–-]\s*[1-5])?/gi)).map(m => zonesIn(m[0]).join('-')).filter(Boolean)
      if (mentions.length > 0 && !mentions.includes(key)) out.push({ rule_id: R, week: w.n, day, detail: 'note names another zone' })
    }
    const rhr = plan.meta.resting_hr ?? input.resting_hr ?? null, max = (plan.meta.max_hr ?? input.max_hr ?? null) as number | null
    for (const { day, session: s } of running(w)) {
      if (!s.zone || typeof s.hr_target !== 'string') continue
      const m = /^\s*(\d+)\s*[–-]\s*(\d+)\s*bpm\s*$/.exec(s.hr_target)
      if (!m || !bandForZoneLabel(s.zone, rhr, max) || max === null) continue
      const expected = zoneStringFromZoneKeys(zonesTouchedBy(Number(m[1]), Number(m[2]), max, rhr).map(n => `Z${n}`))
      if (expected && s.zone.trim() !== expected) out.push({ rule_id: R, week: w.n, day, detail: `label against the HR target (${expected})` })
    }
    return out
  }),

  // §136: on a plan paced from the level table, every easy, threshold and interval pace asks for a share of VO2max inside
  // that anchor's own range, for the fitness the runner's level implies. Forward-only on its stamp, and off once a time
  // trial has given the plan a measured fitness.
  'INV-PLAN-NO-BENCHMARK-PACES': (plan, ctx) => {
    if (plan.meta.level_paced !== true || typeof plan.meta.vdot === 'number') return []
    const level = levelStructural(ctx)
    const vdot = estimatedVdotForLevel(level)
    const SLACK = 0.01   // the estimate is stored to 1dp and a pace is written to the second
    return plan.weeks.filter(w => governed(w) && w.n > 0).flatMap(w => running(w).flatMap(({ day, session: s }) => {
      if (typeof s.pace_target !== 'string' || s.lr_segment_pace != null || isTimeTrial(s) || classifyStimulus(s) === 'race_pace') return []
      const row = s.type === 'quality' ? catalogueRowFor(s) : null
      const work = row?.category === 'vo2max' ? ['I'] : row ? workAnchorsOf(row) as string[] : []
      const anchor = s.type === 'easy' ? 'E' : work.length && work.every(a => a === work[0]) ? work[0] : null
      if (anchor !== 'E' && anchor !== 'T' && anchor !== 'I') return []
      const mid = parsePaceMidpoint(s.pace_target)
      if (mid == null) return []
      const f = fractionAtPace(vdot, mid), [lo, hi] = PACE_FRACTIONS[anchor]
      return f < lo - SLACK || f > hi + SLACK
        ? [{ rule_id: 'INV-PLAN-NO-BENCHMARK-PACES' as RuleId, week: w.n, day, detail: `${anchor} pace asks for ${Math.round(f * 100)}% of VO2max, outside ${lo * 100}-${hi * 100}%` }] : []
    }))
  },

  // §84 Am. 2 (ADR-026): a quality session's HR band is its pace anchor re-expressed in heart rate.
  // §84 Am. 3: an unbenchmarked plan's band is judged against the VDOT its level table implies, which the verifier
  // re-derives from the runner's structural level and the level table in config, not from the stamp's value. Whether the
  // estimate applies at all IS read from the stamp, and must be: a plan built before §84 Am. 3 carries no stamp and keeps
  // its zone-table band (forward-only), so a missing stamp cannot be told from an old plan.
  'INV-PLAN-HR-MATCHES-PACE': (plan, ctx) => {
    const { input } = ctx
    // Forward-only, as the producer is: a plan built before ADR-026 carries zone-table bands and no stamp.
    if (plan.meta.hr_band_source !== 'anchor') return []
    const vdot = typeof plan.meta.vdot_training_anchor === 'number' ? plan.meta.vdot_training_anchor : typeof plan.meta.vdot === 'number' ? plan.meta.vdot
      : typeof plan.meta.vdot_band_estimate === 'number' ? estimatedVdotForLevel(levelStructural(ctx)) : null
    const max = (plan.meta.max_hr ?? input.max_hr ?? null) as number | null, rhr = (plan.meta.resting_hr ?? input.resting_hr ?? null) as number | null
    return plan.weeks.filter(governed).flatMap(w => running(w).flatMap(({ day, session: s }) => {
      if (s.type !== 'quality' || typeof s.hr_target !== 'string') return []
      const m = /^\s*(\d+)\s*[–-]\s*(\d+)\s*bpm\s*$/.exec(s.hr_target)
      if (!m) return []
      const row = catalogueRowFor(s)
      if (classifyStimulus(s) === 'race_pace') return []
      const work = row?.category === 'vo2max' ? ['I'] : !row || row.category === 'aerobic' || row.category === 'ultra_specific' ? ['T'] : workAnchorsOf(row) as string[]
      // §84 Am. 2 (FOUNDER-PLAN-REVIEW-01 Q1): an anchor with no HR band (E, a ceiling) does not null the others.
      const anchors = work.some(a => a === 'T' || a === 'CV' || a === 'I') ? work.filter(a => a === 'T' || a === 'CV' || a === 'I') : work
      const band = bandForPaceAnchors(anchors, s.hr_band_vdot !== undefined ? s.hr_band_vdot : vdot, max, rhr)   // RECAL-HR-BAND-01: a session a recalibration did not re-price is judged at the VDOT it was priced at
      return band && (Number(m[1]) !== band.lo || Number(m[2]) !== band.hi) ? [{ rule_id: 'INV-PLAN-HR-MATCHES-PACE' as RuleId, week: w.n, day, detail: `implies ${band.hr}` }] : []
    }))
  },
}
Object.assign(PREDICATES, BATCH_32)

/** The work-step anchors of a session's derived set, by pace: each derived step paired with its row step, when the two
 *  have the same shape. Written here (the planner's join of the same name is display code). */
function anchorByPace(s: Session): Map<string, string> {
  const out = new Map<string, string>()
  const d = s.derived_set
  const row = catalogueRowFor(s)
  if (!d || !Array.isArray(d.blocks) || !row || !isV2Structure(row.main_set_structure)) return out
  const parsed = StructureV2Schema.safeParse(row.main_set_structure)
  if (!parsed.success || d.blocks.length !== parsed.data.blocks.length) return out
  const pairs: { derived: { pace?: string | null }; structural: (typeof parsed.data.blocks)[number]['steps'][number] }[] = []
  for (let b = 0; b < parsed.data.blocks.length; b++) {
    const ds = d.blocks[b]?.steps, ss = parsed.data.blocks[b].steps
    if (!Array.isArray(ds) || ds.length !== ss.length) return out
    for (let i = 0; i < ss.length; i++) pairs.push({ derived: ds[i], structural: ss[i] })
  }
  for (const p of pairs) if (p.structural.role === 'work' && p.structural.target.kind === 'pace' && p.derived.pace) out.set(p.derived.pace, p.structural.target.anchor)
  return out
}

const BATCH_33: Partial<Record<RuleId, Predicate>> = {
  // §90, §40c: a week's stated km is the sum of its sessions (easy-paced where a session is time-anchored), within a
  // kilometre. Skipped when the plan's VDOT differs from the request's (a repriced plan), and on foundation weeks.
  // 🔴 C1: the fallback easy pace is keyed by the RUNNER's STRUCTURAL level (the axis the planner's own
  // `PACE_GUIDE` fallback is keyed by), not the plan's `meta.fitness_level` label. And the delivered sum
  // now goes through `deliveredKm`, the single owner the three peak-volume rules read, so the rule that
  // detects a dishonest label and the rules that bypass it cannot come to mean different things by "placed".
  'INV-PLAN-WEEKLY-KM-MATCHES-SESSIONS': (plan, ctx) => {
    const { profile } = ctx
    if ((profile.vdot?.value.raw ?? null) !== (plan.meta.vdot ?? null)) return []
    const easy = pricingEasyPace(plan, ctx)
    if (easy == null) return []
    return plan.weeks.flatMap(w => {
      if (w.phase === 'foundation' || w.weekly_km == null || !w.sessions) return []
      const total = deliveredKm(w, easy)   // already rounded to the whole kilometre, the grain the label states
      if (total == null) return []
      return Math.abs(w.weekly_km - total) <= 1 ? [] : [{ rule_id: 'INV-PLAN-WEEKLY-KM-MATCHES-SESSIONS' as RuleId, week: w.n, day: null, detail: `${w.weekly_km} km stated, ${total} placed` }]
    })
  },

  // §125, §120: every work step of a quality session runs at a pace from the runner's own guide (its anchor's band,
  // the goal pace, or any guide band for an unanchored step; a progression's ends at a band's fast end), within 3%.
  // In the weeks a trial's withholding governs, the runner's own race pace stands where the goal stood (§120 Am. 2).
  'INV-PLAN-STEP-PACE-FROM-GUIDE': plan => {
    const goalBand = plan.meta.goal_pace_per_km
    const centre = (b: string): number | null => { const s = Array.from(b.matchAll(/(\d+):(\d{2})/g)).map(m => Number(m[1]) * 60 + Number(m[2])); return s.length ? s.reduce((a, c) => a + c, 0) / s.length : null }
    const near = (v: number, pool: number[]) => pool.some(p => p > 0 && Math.abs(v - p) / p <= 0.03)
    const goals0: number[] = []
    if (goalBand) { const c = centre(goalBand); if (c != null) goals0.push(c); const m = parsePaceMidpoint(goalBand); if (m != null) { const c2 = centre(bandAround(m, 2)); if (c2 != null) goals0.push(c2) } }
    // RECAL-CHECKER-PAST-WEEKS-01: each week against the guide of the fitness it was priced at, one guide per fitness.
    const guides = new Map<string, { bands: Record<string, string | undefined>; centres: number[]; ceilings: number[] } | null>()
    const guideFor = (n: number) => {
      const at = pricedAt(plan, n), key = `${at.vdot}|${at.anchor}`
      if (!guides.has(key)) {
        if (at.vdot == null || at.anchor == null) guides.set(key, null)
        else {
          const bands = anchorBands(at.anchor, at.vdot) as Record<string, string | undefined>
          const admitted = new Set<string>(Object.values(bands) as string[])
          if (goalBand) { admitted.add(goalBand); const m = parsePaceMidpoint(goalBand); if (m != null) admitted.add(bandAround(m, 2)) }
          guides.set(key, {
            bands,
            centres: Array.from(admitted).map(centre).filter((x): x is number => x != null),
            ceilings: Array.from(admitted).map(b => centre(fastEnd(b) ?? '')).filter((x): x is number => x != null),
          })
        }
      }
      return guides.get(key)!
    }
    return plan.weeks.flatMap(w => {
      const g0 = guideFor(w.n)
      if (!g0) return []
      // §120 Am. 2's trial clause: in the weeks a trial's withholding governs, the runner's own race pace is admitted
      // exactly as the goal is, as the pace and as the ±2% band generation writes around it.
      const ownCentres = trialRacePaces(plan, w.n).flatMap(own => [own * 60, centre(bandAround(own, 2))]).filter((x): x is number => x != null)
      const goals = goals0.concat(ownCentres)
      const g = { ...g0, centres: g0.centres.concat(ownCentres) }
      const { bands, centres, ceilings } = g
      return Object.values(w.sessions ?? {}).flatMap(s => {
        if (!s || s.type !== 'quality' || !s.derived_set) return []
        const anchorOf = anchorByPace(s)
        const off = Array.from(new Set(s.derived_set.blocks.flatMap(b => b.steps).filter(st => st.role === 'work' && st.pace).map(st => st.pace as string))).filter(band => {
          const anchor = anchorOf.get(band)
          if (anchor && !band.includes('\u2192')) {
            const target = bands[anchor] ? centre(bands[anchor]!) : null, c = centre(band)
            return c != null && target != null && !near(c, [target, ...goals])
          }
          if (band.includes('→')) { const ends = band.split('→').map(centre); return !ends.some(e => e == null) && !ends.every(e => near(e!, ceilings)) }
          const c = centre(band)
          return c != null && !near(c, centres)
        })
        return off.length ? [{ rule_id: 'INV-PLAN-STEP-PACE-FROM-GUIDE' as RuleId, week: w.n, day: null, detail: `off-guide ${off.join(', ')}` }] : []
      })
    })
  },
}
Object.assign(PREDICATES, BATCH_33)

// Batch 34 — the base-build and staged plans (§116–§118). These read the records a base-build plan keeps on itself
// (`base_build_start_km`, `onramp_spaced`, `onramp_profile`, `staged_race`, `generator_input`), as validatePlan's
// base-build validators do: they are the plan's construction record, not a label it gives itself.
type BBMeta = { base_build_start_km?: number; onramp_spaced?: boolean; onramp_long_run?: boolean; onramp_placed?: boolean; onramp_priced?: boolean; onramp_profile?: string; generator_input?: GeneratorInput
  staged_race?: { door_km: number; checkpoint_week: number; race_weeks: number }; walk_run_carried?: boolean; walk_run_resumed?: boolean }
const bbMeta = (p: Plan) => p.meta as unknown as BBMeta
const rampOf = (p: Plan) => (p.weeks ?? []).filter(w => w.phase === 'base_build')
const isDl = (w: Week) => w.type === 'deload' || w.badge === 'deload'
const rampRuns = (w: Week) => Object.values(w.sessions ?? {}).filter((s): s is Session => !!s && s.type !== 'rest' && s.type !== 'cross-train')
const rampKm = (w: Week | undefined) => w?.weekly_km ?? 0
const longestRun = (w: Week) => Math.max(0, ...rampRuns(w).map(s => sessionKmSelfPaced(s) ?? 0))
// §116 Am. 17. Whether the ramp CLIMBS is asked of the week as planned: a week cut for the runner is not a ramp that stalled.
// What the NEXT week may step up FROM is the planned size once, and what was left of it when the week beside it was cut too.
// An injury skip or short long runs in the same week take the long run's right to resume away. The week's distance is read as
// planned there, as it always was: not ruled, and holding it would refuse an injured runner the easier week.
/** Held by the runner's limit, or cut since: a cut moves the runs off the limit, and the week was judged as planned when it was built. */
const heldOrCut = (w: Week, gi: GeneratorInput | undefined): boolean => !!w.eased_from || budgetHeld(w, gi)
const RESUMES_THE_RAMP: ReadonlySet<string> = new Set(['fatigue_accumulation', 'acute_chronic_high'])
// A recovery ease on the day itself changes nothing: the planned size stays the planned size (§45 Am. 4, §59).
const cutsOf = (w: Week | undefined) => w?.eased_from?.why.filter(t => t !== 'readiness_signal') ?? []
const easedFrom = (w: Week | undefined) => {
  const why = cutsOf(w)
  return why.length && why.every(t => RESUMES_THE_RAMP.has(t)) ? w!.eased_from : undefined
}
const climbKm = (w: Week | undefined) => w?.eased_from?.km ?? rampKm(w)
// Volume and the longest run are judged apart: a second cut that left the longest run alone does not break its run of one.
const forLoad = (w: Week | undefined) => cutsOf(w).some(t => RESUMES_THE_RAMP.has(t) || t === 'unknown')   // a cut whose reason was lost holds
const stepKm = (ramp: Week[], i: number) => forLoad(ramp[i]) && !resumesAt(i, x => forLoad(ramp[x])) ? rampKm(ramp[i]) : climbKm(ramp[i])
const longestCut = (w: Week | undefined) => !!cutsOf(w).length && longestRun(w!) < w!.eased_from!.longest_km - 0.05   // for any reason: two running is two
const stepLongest = (ramp: Week[], i: number) => easedFrom(ramp[i]) && resumesAt(i, x => longestCut(ramp[x])) ? ramp[i].eased_from!.longest_km : longestRun(ramp[i])
// §116 Am. 14 — a ramp week is HELD BY THE RUNNER'S BUDGET when every easy run on a weekday with a stated limit sits at
// it, and at least one does: one more rounding step (DISTANCE_ROUNDING_PRECISION_KM, the grid the producer sizes on) at
// that run's own pace would pass the stated minutes. Recomputed from the sessions and the runner's stated limits, never
// from a stamp. Long runs are excluded: §122 Am. 1 exempts them from the weekday limit.
const budgetHeld = (w: Week, gi: GeneratorInput | undefined): boolean => {
  if (!gi) return false
  let atLimit = 0
  for (const [day, s] of Object.entries(w.sessions ?? {}) as [string, Session | undefined][]) {
    if (!s || s.type !== 'easy' || isLongRun(s) || !(WEEKDAYS as ReadonlySet<string>).has(day)) continue
    // The runner's stated limit for the day, read from the input here rather than through the planner's
    // `weekdayBudgetFor` (independence: a shared reader would carry a bug to both sides).
    const cap = (gi?.day_budgets as Record<string, number | undefined> | null | undefined)?.[day] ?? gi?.max_weekday_mins ?? undefined
    if (cap == null) continue
    const km = s.distance_km, mins = s.duration_mins
    if (!km || !mins) return false
    // `duration_mins` is whole minutes, so the run's pace is known only to ±0.5 min over its distance: take the slow end.
    if ((km + GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM) * ((mins + 0.5) / km) <= cap + 1e-9) return false
    atLimit++
  }
  return atLimit > 0
}
const stagedOf = (p: Plan) => { const s = bbMeta(p).staged_race; return s && typeof s.door_km === 'number' && typeof s.checkpoint_week === 'number' ? s : null }

/** §44's race-block weeks for a request: the distance's block, plus the returning-runner shift. */
function raceBlockWeeks(i: GeneratorInput): number {
  const x = i as GeneratorInput & { returning_runner_allowance_active?: boolean; fresh_return_active?: boolean }
  const returning = !!x.returning_runner_allowance_active || !!x.fresh_return_active
    || (i.weeks_at_current_volume !== undefined && i.weeks_at_current_volume < GENERATION_CONFIG.FRESH_RETURN_WEEKS_THRESHOLD)
  return GENERATION_CONFIG.PREP_TIME_THRESHOLDS[raceDistanceKey(i.race_distance_km)].block + (returning ? GENERATION_CONFIG.PREP_TIME_RETURNING_RUNNER_SHIFT_WEEKS : 0)
}

const BATCH_34: Partial<Record<RuleId, Predicate>> = {
  // §116: the on-ramp is all easy.
  'INV-PLAN-ONRAMP-ALL-EASY': plan => rampOf(plan).flatMap(w => rampRuns(w).filter(s => isHardEffort(s) || s.type === 'race')
    .map(s => ({ rule_id: 'INV-PLAN-ONRAMP-ALL-EASY' as RuleId, week: w.n, day: null, detail: `a ${s.type} session` }))),

  // §116: every build week climbs on the last (a knee/shin ramp may equal it straight after a deload); the ramp never
  // ends on a deload; on a knee/shin ramp each week stays inside the injury cap and returns from a deload no higher
  // than before it, and each cycle's pre-deload week gains on the last.
  'INV-PLAN-ONRAMP-CURVE-CLIMBS': plan => {
    const ramp = rampOf(plan)
    if (!ramp.length) return []
    const out: Raw[] = []
    const R = 'INV-PLAN-ONRAMP-CURVE-CLIMBS' as RuleId
    const capped = bbMeta(plan).onramp_profile === 'volume_capped_injury'
    const build = ramp.filter(w => !isDl(w))
    for (let i = 1; i < build.length; i++) {
      const j = ramp.indexOf(build[i])
      const mayEqual = capped && j > 0 && isDl(ramp[j - 1])
      // §116 Am. 14: a week the runner's own weekday limit holds may sit at or below the last; the budget, not the ramp,
      // stopped it. Never-climbing blocks are withheld before generation returns (`budget_cannot_climb`).
      if (heldOrCut(build[i], bbMeta(plan).generator_input)) continue
      const at = climbKm(build[i]), last = climbKm(build[i - 1])
      if (mayEqual ? at < last : at <= last) out.push({ rule_id: R, week: build[i].n, day: null, detail: vs('does not climb', at, last) })
    }
    const last = ramp[ramp.length - 1]
    if (isDl(last)) out.push({ rule_id: R, week: last.n, day: null, detail: 'ends on a deload' })
    if (capped) {
      for (let j = 1; j < ramp.length; j++) {
        const w = ramp[j], prev = ramp[j - 1]
        if (isDl(w)) continue
        const bounce = isDl(prev) && j >= 2
        const limit = bounce ? stepKm(ramp, j - 2) : stepKm(ramp, j - 1) * (1 + GENERATION_CONFIG.INJURY_WEEKLY_INCREASE_CAP_PCT / 100) + 0.1
        if (rampKm(w) > limit + 1e-9) out.push({ rule_id: R, week: w.n, day: null, detail: vs(bounce ? 'returns above its pre-deload week' : 'over the injury cap', rampKm(w), limit) })
      }
      const pre = ramp.filter((w, j) => j + 1 < ramp.length && isDl(ramp[j + 1]) && !isDl(w))
      // §116 Am. 14: a pre-deload week the runner's weekday limit holds is exempt, as a held build week is above.
      for (let j = 1; j < pre.length; j++) if (!heldOrCut(pre[j], bbMeta(plan).generator_input) && climbKm(pre[j]) <= climbKm(pre[j - 1])) out.push({ rule_id: R, week: pre[j].n, day: null, detail: vs('a cycle that does not gain', climbKm(pre[j]), climbKm(pre[j - 1])) })
    }
    return out
  },

  // §116 Am. 12: the longest run steps by at most LONG_RUN_PROGRESSION_CAP_PCT between build weeks; on a spaced ramp a
  // deload never holds a longer run than the build week before it.
  'INV-PLAN-ONRAMP-PER-RUN-STEP': plan => {
    const ramp = rampOf(plan), out: Raw[] = []
    const R = 'INV-PLAN-ONRAMP-PER-RUN-STEP' as RuleId
    let prev: number | null = null
    for (let i = 0; i < ramp.length; i++) {
      const w = ramp[i], l = longestRun(w)
      if (i > 0 && !isDl(w) && !isDl(ramp[i - 1]) && prev != null && prev > 0 && 100 * (l - prev) / prev > GENERATION_CONFIG.LONG_RUN_PROGRESSION_CAP_PCT + 0.5)
        out.push({ rule_id: R, week: w.n, day: null, detail: vs('longest run steps too far', l, prev) })
      prev = stepLongest(ramp, i)
    }
    if (bbMeta(plan).onramp_spaced === true) {
      let lastBuild: number | null = null
      for (const [i, w] of Array.from(ramp.entries())) {
        const l = longestRun(w)
        if (isDl(w) && lastBuild != null && l > lastBuild + 0.05) out.push({ rule_id: R, week: w.n, day: null, detail: vs('a deload holding a longer run', l, lastBuild) })
        if (!isDl(w)) lastBuild = stepLongest(ramp, i)
      }
    }
    return out
  },

  // §116 Am. 13 (BASEBUILD-NO-LONG-RUN-01): on a ramp built under it, the long run governs the week. (a) A non-deload week
  // with two or more runs whose largest reaches the runner's long floor carries exactly one long run, unless the climb
  // guard forbids one: a long run within its step, with the easy runs held under it, would leave the week below the last
  // build week (§116 Am. 1), and the week is then equal runs by the ruling; (b) that run is at
  // least LONG_RUN_MIN_RATIO_VS_EASY × every other run, to 0.1 km; (c) between build weeks it steps by no more than
  // LONG_RUN_PROGRESSION_CAP_PCT or BASE_BUILD_LONG_RUN_STEP_MAX_KM, whichever is tighter, to 0.1 km.
  'INV-PLAN-ONRAMP-LONG-RUN': plan => {
    if (bbMeta(plan).onramp_long_run !== true) return []
    const R = 'INV-PLAN-ONRAMP-LONG-RUN' as RuleId
    const longFloor = floors(bbMeta(plan).generator_input?.longest_recent_run_km).long
    const ratio = GENERATION_CONFIG.LONG_RUN_MIN_RATIO_VS_EASY
    const out: Raw[] = []
    const gi = bbMeta(plan).generator_input
    const nRuns = Math.min(gi?.days_available ?? 4, 7 - normaliseDays(gi?.days_cannot_train ?? []).size,
      GENERATION_CONFIG.MAX_TRAINING_DAYS_PER_WEEK)
    const stepCap = (prev: number) => Math.min(prev * (1 + GENERATION_CONFIG.LONG_RUN_PROGRESSION_CAP_PCT / 100),
      prev + GENERATION_CONFIG.BASE_BUILD_LONG_RUN_STEP_MAX_KM)
    let prevLongest: number | null = null, lastBuildKm: number | null = null
    const ramp = rampOf(plan)
    for (const [i, w] of Array.from(ramp.entries())) {
      const rs = rampRuns(w), kms = rs.map(s => sessionKmSelfPaced(s) ?? 0)
      const longs = rs.filter(s => isLongRun(s))
      const lr = longs.length === 1 ? longs[0] : null
      const lrKm = lr ? sessionKmSelfPaced(lr) ?? 0 : null
      // The long run the ramp could place: inside its step AND its share of the week (the derived r / (r + n − 1),
      // floored at FOUNDATION_LONG_RUN_MAX_PCT, capped at LONG_RUN_MAX_PCT_OF_WEEKLY), n being the runner's open days.
      const climbForbids = (() => {
        const pct = Math.min(GENERATION_CONFIG.LONG_RUN_MAX_PCT_OF_WEEKLY,
          Math.max(GENERATION_CONFIG.FOUNDATION_LONG_RUN_MAX_PCT, nRuns >= 2 ? 100 * ratio / (ratio + nRuns - 1) : 100))
        const long = Math.floor(Math.min(prevLongest == null ? Infinity : stepCap(prevLongest), climbKm(w) * pct / 100) * 10 + 1e-9) / 10
        if (long < longFloor - 1e-9) return true
        const held = Math.floor((long / ratio) * 10 + 1e-9) / 10
        // §116 Am. 16: a §12-capped ramp never holds a week below its own curve, so its guard is the week itself.
        if (bbMeta(plan).onramp_profile === 'volume_capped_injury') return long + held * (rs.length - 1) <= climbKm(w) + 0.05
        if (lastBuildKm == null) return false
        return long + held * (rs.length - 1) <= lastBuildKm + 0.05
      })()
      if (!isDl(w) && rs.length >= 2 && Math.max(0, ...kms) >= longFloor - 1e-9) {
        // §116 Am. 14: a week the runner's weekday limit holds may carry equal runs: the volume the capped days could not
        // take moved to the open days, which then out-grow the long run's ratio. Proven from the plan (`budgetHeld`).
        if (longs.length !== 1 && !(longs.length === 0 && (climbForbids || heldOrCut(w, gi)))) out.push({ rule_id: R, week: w.n, day: null, detail: `${longs.length} long runs in a ${rs.length}-run week` })
        else if (lrKm != null) {
          // Named by its day, so an easing is not refused for a run already done (§112 Am. 2, `DONE_RUN_NOT_REFUSED_BY`).
          for (const [day, s] of Object.entries(w.sessions ?? {}) as [VerifierDay, Session | undefined][]) {
            const over = s && s !== lr && rs.includes(s) ? sessionKmSelfPaced(s) ?? 0 : 0
            if (lrKm < ratio * over - 0.1 - 1e-9) out.push({ rule_id: R, week: w.n, day, detail: vs('long run under §9\'s ratio to an easy run', lrKm, over) })
          }
          // The step is from the previous week's LONGEST run of any kind, as the producer bounds it, so the first long run
          // after an equal-run week is checked too.
          if (prevLongest != null && lrKm > stepCap(prevLongest) + 0.1 + 1e-9) out.push({ rule_id: R, week: w.n, day: null, detail: vs('long run steps too far', lrKm, prevLongest) })
        }
      }
      if (kms.length && Math.max(...kms) > 0) prevLongest = stepLongest(ramp, i)
      if (!isDl(w)) lastBuildKm = climbKm(w)
    }
    return out
  },

  // §116 Am. 14 (BASEBUILD-DURATION-01): a ramp built under it states, each week, what its runs place, to within
  // ONRAMP_DELIVERED_DRIFT_TOLERANCE_PCT or 0.1 km per run (each run is floored to 0.1 km), whichever is larger.
  'INV-PLAN-ONRAMP-DELIVERED-MATCHES': plan => {
    if (bbMeta(plan).onramp_placed !== true) return []
    const tol = GENERATION_CONFIG.ONRAMP_DELIVERED_DRIFT_TOLERANCE_PCT / 100
    return rampOf(plan).flatMap(w => {
      const runs = rampRuns(w).filter(s => s.type !== 'strength')
      const kms = runs.map(s => sessionKmSelfPaced(s))
      if (!runs.length || kms.some(k => k == null) || rampKm(w) <= 0) return []
      const placed = kms.reduce((a: number, k) => a + (k ?? 0), 0)
      return Math.abs(rampKm(w) - placed) > Math.max(rampKm(w) * tol, 0.1 * runs.length) + 1e-9
        ? [{ rule_id: 'INV-PLAN-ONRAMP-DELIVERED-MATCHES' as RuleId, week: w.n, day: null, detail: vs('states a week its runs do not place', rampKm(w), r2(placed)) }] : []
    })
  },

  // §116 Am. 15 (BASEBUILD-DURATION-UNBENCHMARKED-01): on a ramp stamped `onramp_priced`, every run carries its minutes, so the
  // runner's weekday limit can bind whether or not they gave a benchmark (the level table prices the rest).
  'INV-PLAN-ONRAMP-PRICED': plan => {
    if (bbMeta(plan).onramp_priced !== true) return []
    return rampOf(plan).flatMap(w => {
      const n = rampRuns(w).filter(s => s.type !== 'strength' && !(typeof s.duration_mins === 'number' && s.duration_mins > 0)).length
      return n > 0 ? [{ rule_id: 'INV-PLAN-ONRAMP-PRICED' as RuleId, week: w.n, day: null, detail: `${n} run(s) with no minutes, so a weekday limit cannot bind` }] : []
    })
  },

  // §116 Am. 14 (Willy, C2): on a ramp built under it, no run carries more than LONG_RUN_MAX_PCT_OF_WEEKLY of a week
  // with two or more runs, measured on the PLACED week (§52, which a capped weekday run would otherwise breach).
  'INV-PLAN-ONRAMP-LR-SHARE': plan => {
    if (bbMeta(plan).onramp_placed !== true) return []
    const cap = GENERATION_CONFIG.LONG_RUN_MAX_PCT_OF_WEEKLY / 100
    return rampOf(plan).flatMap(w => {
      const kms = rampRuns(w).filter(s => s.type !== 'strength').map(s => sessionKmSelfPaced(s) ?? 0)
      const total = kms.reduce((a, k) => a + k, 0)
      if (kms.length < 2 || total <= 0) return []
      const top = Math.max(...kms)
      return top / total > cap + 0.005
        ? [{ rule_id: 'INV-PLAN-ONRAMP-LR-SHARE' as RuleId, week: w.n, day: null, detail: `a run at ${Math.round(100 * top / total)}% of the week: ${r2(top)} of ${r2(total)} km` }] : []
    })
  },

  // §116 (R1): on a spaced ramp, runs sit on consecutive days no more often than the runner's open days force.
  'INV-PLAN-ONRAMP-SPACED': plan => {
    if (bbMeta(plan).onramp_spaced !== true) return []
    const ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
    const blocked = new Set((bbMeta(plan).generator_input?.days_cannot_train ?? []).map(d => String(d).slice(0, 3).toLowerCase()))
    const open = ORDER.filter(d => !blocked.has(d))
    const pairs = (days: string[]) => { let n = 0; for (let a = 0; a < days.length; a++) for (let b = a + 1; b < days.length; b++) { const g = Math.abs(ORDER.indexOf(days[a]) - ORDER.indexOf(days[b])); if (g === 1 || g === 6) n++ } return n }
    const fewest = (k: number) => { let best = Infinity; const go = (from: number, c: string[]) => { if (c.length === k) { best = Math.min(best, pairs(c)); return } for (let a = from; a < open.length; a++) go(a + 1, [...c, open[a]]) }; go(0, []); return best }
    return rampOf(plan).flatMap(w => {
      const days = Object.entries(w.sessions ?? {}).filter(([, s]) => s && s.type !== 'rest' && s.type !== 'cross-train').map(([d]) => d)
      const can = fewest(days.length)
      return Number.isFinite(can) && pairs(days) > can ? [{ rule_id: 'INV-PLAN-ONRAMP-SPACED' as RuleId, week: w.n, day: null, detail: `${pairs(days)} consecutive pairs against ${can}` }] : []
    })
  },

  // §118: a base-build block ends within MAX_BASE_BUILD_RATIO of where it started.
  'INV-PLAN-GET-RUNNING-BUILD-RATIO': plan => {
    const start = Number(bbMeta(plan).base_build_start_km ?? 0), ramp = rampOf(plan)
    if (!(start > 0) || !ramp.length) return []
    const end = ramp[ramp.length - 1].weekly_km ?? 0
    return end / start > GENERATION_CONFIG.MAX_BASE_BUILD_RATIO + 0.01 ? [{ rule_id: 'INV-PLAN-GET-RUNNING-BUILD-RATIO', week: ramp[ramp.length - 1].n, day: null, detail: `${(end / start).toFixed(2)}x` }] : []
  },

  // §116 Am. 9: a staged plan holds base building (or a walk-run start) only, ends at its checkpoint, and leaves the
  // race block at least §44's weeks.
  'INV-PLAN-STAGED-NO-RACE-BLOCK': plan => {
    const st = stagedOf(plan)
    if (!st) return []
    const out: Raw[] = []
    const R = 'INV-PLAN-STAGED-NO-RACE-BLOCK' as RuleId
    for (const w of plan.weeks ?? []) if (w.phase !== 'base_build' && w.phase !== 'walk_run_start') out.push({ rule_id: R, week: w.n, day: null, detail: `a ${w.phase} week` })
    if ((plan.weeks?.length ?? 0) !== st.checkpoint_week) out.push({ rule_id: R, week: st.checkpoint_week, day: null, detail: vs('does not end at the checkpoint', plan.weeks?.length ?? 0, st.checkpoint_week) })
    const gi = bbMeta(plan).generator_input
    if (gi && (plan.weeks ?? []).some(w => w.phase === 'base_build') && st.race_weeks < raceBlockWeeks(gi)) out.push({ rule_id: R, week: st.checkpoint_week, day: null, detail: vs('race block too short', st.race_weeks, raceBlockWeeks(gi)) })
    return out
  },
}
Object.assign(PREDICATES, BATCH_34)
/** The rules whose population is base-build and staged plans: compared in `verifierBaseBuild.test.ts`, against the
 *  base-build validators, rather than in the race-plan harness (where both checkers are silent on them). */
export const BASE_BUILD_RULES = [...Object.keys(BATCH_34), 'INV-PLAN-WALKRUN-START-PROGRESSION',
  // ADR027-B3-STRICT-01 / sitting E1 — this rule's population is base-build plans, so it is
  // compared in `verifierBaseBuild.test.ts` against the base-build validators rather than in the
  // race harness, where both checkers were silent on it and it sat in `DEAD_IN_PRODUCTION`.
  'INV-PLAN-ZONE-LABEL-HAS-PRESCRIPTION'] as RuleId[]

const BATCH_35: Partial<Record<RuleId, Predicate>> = {
  // §116, §117 Am. 7, §118 Am. 4: a runner routed to a walk-run start gets one (warn where the route is not ratified:
  // not staged and above §116's floor); the walk-run block comes first, holds its sessions and minutes at one level a
  // week, starts at the right rung, never steps down or by more than one, holds on a deload, and ends at §117's level;
  // and running weeks after it keep the run-walk pattern. The start volume is worked out from the plan's STORED request
  // with the checker's own formula (code review: the L1 profile is the runner's request, which the checkpoint path
  // replaces with observed volume).
  'INV-PLAN-WALKRUN-START-PROGRESSION': plan => {
    const C = GENERATION_CONFIG, weeks = plan.weeks ?? [], m = bbMeta(plan), gi = m.generator_input
    const wr = weeks.filter(w => w.phase === 'walk_run_start'), carried = m.walk_run_carried === true
    const out: Raw[] = []
    const push = (week: number, detail: string, severity: 'error' | 'warn' = 'error') => out.push({ rule_id: 'INV-PLAN-WALKRUN-START-PROGRESSION', week, day: null, detail, severity })
    const start = gi ? startVolume(gi) : 0
    const below = start < C.BASE_BUILD_ONRAMP_MIN_START_KM
    const prescribed = below || (typeof gi?.longest_recent_run_km === 'number' && gi.longest_recent_run_km < C.WALK_RUN_START_MIN_LONGEST_RUN_KM)
    if ((wr.length > 0 || weeks.some(w => w.phase === 'base_build')) && wr.length === 0 && !carried && gi && prescribed) {
      const first = weeks.find(w => w.phase === 'base_build')
      push(first?.n ?? 1, 'routed to a walk-run start, given continuous running', stagedOf(plan) || below ? 'error' : 'warn')
    }
    if (wr.length === 0 && !carried) return out
    const runs = (w: Week) => Object.values(w.sessions ?? {}).filter((s): s is Session => !!s && s.type !== 'rest' && s.type !== 'cross-train' && s.type !== 'strength')
    const rank = (l: { run_mins: number; walk_mins: number }) => l.run_mins * 10 - l.walk_mins
    const open = 7 - new Set((gi?.days_cannot_train ?? []).map(d => String(d).slice(0, 3).toLowerCase())).size
    const want = Math.min(C.WALK_RUN_START_SESSIONS, open)
    const firstRun = weeks.findIndex(w => w.phase === 'base_build')
    const lastWr = weeks.reduce((at, w, i) => (w.phase === 'walk_run_start' ? i : at), -1)
    if (firstRun >= 0 && firstRun < lastWr) push(weeks[firstRun].n, 'a running week before the walk-run start ends')
    let prev: number | null = null, prevRun = 0
    for (const w of wr) {
      const ss = runs(w)
      if (ss.length !== want) push(w.n, `session count ${ss.length}, not ${want}`)
      const levels = ss.map(s => s.walk_run_level)
      if (levels.some(l => !l) || ss.some(s => s.duration_mins !== C.WALK_RUN_START_MINS)) { push(w.n, 'a session without its level or minutes'); continue }
      const r = Math.max(...levels.map(l => rank(l!)))
      if (Math.min(...levels.map(l => rank(l!))) !== r) push(w.n, 'mixed levels')
      if (prev === null) {
        const first = m.walk_run_resumed === true ? { run_mins: C.FINISH_GOAL_RUNWALK_RUN_MINS, walk_mins: C.FINISH_GOAL_RUNWALK_WALK_MINS } : { run_mins: C.WALK_RUN_START_RUN_MINS, walk_mins: C.WALK_RUN_START_WALK_MINS }
        if (r !== rank(first)) push(w.n, vs('starts at the wrong level', r, rank(first)))
      } else if (isDl(w)) {
        if (r !== prev) push(w.n, vs('a deload that does not hold the level', r, prev))
      } else if (r < prev) push(w.n, vs('steps down the ladder', r, prev))
      else if (r > prev) {
        const l = levels[0]!
        const last = l.run_mins === C.FINISH_GOAL_RUNWALK_RUN_MINS && l.walk_mins === C.FINISH_GOAL_RUNWALK_WALK_MINS
        // The value names the step and the walk, signed, so a bigger step or a further walk changes the fingerprint.
        const d = l.run_mins - prevRun, step = d >= 0 ? `+${d}` : `${d}`
        if (d !== 1 || (!last && l.walk_mins !== C.WALK_RUN_START_WALK_MINS)) push(w.n, `steps more than one level: run ${step}, walk ${l.walk_mins}`)
      }
      prev = r
      prevRun = levels[0]!.run_mins
    }
    if (wr.length > 0 && prev !== null && prev !== rank({ run_mins: C.FINISH_GOAL_RUNWALK_RUN_MINS, walk_mins: C.FINISH_GOAL_RUNWALK_WALK_MINS })) push(wr[wr.length - 1].n, vs('ends below the run-walk level', prev, rank({ run_mins: C.FINISH_GOAL_RUNWALK_RUN_MINS, walk_mins: C.FINISH_GOAL_RUNWALK_WALK_MINS })))
    for (const w of weeks.filter(x => x.phase === 'base_build')) if (runs(w).some(s => !s.run_walk_strategy)) push(w.n, 'a running week that drops the run-walk pattern')
    return out
  },
}
Object.assign(PREDICATES, BATCH_35)

const BATCH_36: Partial<Record<RuleId, Predicate>> = {
  // §14 Am.: on a base-build plan that can derive an HR band, a zone label shown to the runner has a target behind it.
  'INV-PLAN-ZONE-LABEL-HAS-PRESCRIPTION': plan => {
    const m = plan.meta as unknown as Record<string, unknown>
    if (m.plan_kind !== 'base_build' || m.hr_derived_max == null) return []
    return plan.weeks.flatMap(w => daysOf(w).flatMap(({ day, session: s }) =>
      s?.zone && !s.hr_target ? [{ rule_id: 'INV-PLAN-ZONE-LABEL-HAS-PRESCRIPTION' as RuleId, week: w.n, day, detail: 'a zone with no target' }] : []))
  },
}
Object.assign(PREDICATES, BATCH_36)

// Batch 37 — post-race maintenance plans (§75). The block is judged against the three facts the plan recorded when it
// was built (`source_base_weekly_km`, `source_injured`, `source_run_days_per_week`), as `validateStoredPlan` does; a
// plan without its base volume predates the stamp and is not judged here (the old validator returns null for it).
const maintOf = (p: Plan) => {
  const m = p.meta
  return m.plan_kind === 'maintenance' && typeof m.source_base_weekly_km === 'number' && m.source_base_weekly_km > 0
    ? { base: m.source_base_weekly_km, injured: m.source_injured ?? false, days: m.source_run_days_per_week ?? null } : null
}
const placedOf = (w: Week) => daysOf(w).filter((x): x is { day: VerifierDay; session: Session } => !!x.session)
const M = GENERATION_CONFIG.POST_RACE_MAINTENANCE_BLOCK
const maint = (f: (plan: Plan, mt: NonNullable<ReturnType<typeof maintOf>>) => Raw[]): Predicate => plan => { const mt = maintOf(plan); return mt ? f(plan, mt) : [] }

const BATCH_37: Partial<Record<RuleId, Predicate>> = {
  // §75: every maintenance week keeps a rest day.
  'INV-MAINT-REST-DAY': maint(plan => plan.weeks.flatMap(w => {
    const placed = placedOf(w).map(x => x.session)
    return placed.some(s => s.type === 'rest') || placed.filter(s => s.type !== 'rest').length < 7 ? [] : [{ rule_id: 'INV-MAINT-REST-DAY' as RuleId, week: w.n, day: null, detail: 'no rest day' }]
  })),
  // §75: a restoration (phase 1) week holds easy running, rest and cross-training only.
  'INV-MAINT-PHASE1-SESSION-TYPES': maint(plan => plan.weeks.filter(w => w.phase === 'maintenance_restoration').flatMap(w =>
    placedOf(w).filter(({ session: s }) => s.type !== 'rest' && !['easy', 'rest', 'cross-train', 'cross_train'].includes(s.type))
      .map(({ day, session: s }) => ({ rule_id: 'INV-MAINT-PHASE1-SESSION-TYPES' as RuleId, week: w.n, day, detail: `a ${s.type} session` })))),
  // §75: a phase 2 week carries at most PHASE2_QUALITY_PER_WEEK quality sessions.
  'INV-MAINT-QUALITY-CAP': maint(plan => plan.weeks.filter(w => w.phase !== 'maintenance_restoration').flatMap(w => {
    const n = placedOf(w).filter(x => isQualitySession(x.session)).length
    return n > M.PHASE2_QUALITY_PER_WEEK ? [{ rule_id: 'INV-MAINT-QUALITY-CAP' as RuleId, week: w.n, day: null, detail: `${n} quality sessions` }] : []
  })),
  // §75: no week runs more than VOLUME_CEILING_PCT_OF_BASE of the race plan's base volume.
  'INV-MAINT-VOLUME-CEILING': maint((plan, mt) => plan.weeks.filter(w => w.weekly_km > mt.base * (M.VOLUME_CEILING_PCT_OF_BASE / 100) + 0.1)
    .map(w => ({ rule_id: 'INV-MAINT-VOLUME-CEILING' as RuleId, week: w.n, day: null, detail: `${w.weekly_km} km over the ceiling` }))),
  // §75: no week runs on more days than the race plan did.
  'INV-MAINT-CADENCE': maint((plan, mt) => mt.days == null ? [] : plan.weeks.flatMap(w => {
    const n = placedOf(w).filter(x => !['rest', 'cross-train', 'cross_train'].includes(x.session.type)).length
    return n > mt.days! ? [{ rule_id: 'INV-MAINT-CADENCE' as RuleId, week: w.n, day: null, detail: `${n} run days` }] : []
  })),
  // §75: an injured runner's block carries no strides.
  //
  // 🔴 ADR027-B3-STRICT-01 / sitting B11 — THE STRIDE SIGNAL IS THE COACH NOTE, NOT THE LABEL.
  // `validatePlan` tested `/strides/i` against `session.label`, which is D-17's forbidden shape:
  // the enricher may rewrite a display string, so an injured runner's plan could pass or fail on
  // copy nobody changed deliberately. The foundation rule already reads the signal the engine
  // actually stamps — `coach_notes` — and the board ruled this one onto the same source. Both are
  // checked here: a label that still says strides is not ignored, but a note that says so no
  // longer escapes.
  'INV-MAINT-INJURY-EASY-ONLY': maint((plan, mt) => !mt.injured ? [] : plan.weeks.flatMap(w => placedOf(w)
    .filter(x => {
      const notes = Array.isArray(x.session.coach_notes) ? x.session.coach_notes.join(' ') : String(x.session.coach_notes ?? '')
      return /strides/i.test(notes) || /strides/i.test(x.session.label ?? '')
    }).map(({ day }) => ({ rule_id: 'INV-MAINT-INJURY-EASY-ONLY' as RuleId, week: w.n, day, detail: 'strides for an injured runner' })))),
  // §75: no race-specific or ultra-specific session.
  //
  // 🔴 ADR027-B3-STRICT-01 / sitting B12 — AS WRITTEN IT COULD NEVER FIRE. `validatePlan` reads a
  // `category` off the SESSION, and a generated session does not carry one: the category lives on
  // the session's **catalogue row**, joined by the `catalogue_id` ADR-018 stamps at construction.
  // So a rule forbidding race-specific work in a maintenance block was unwakeable for every plan
  // that has ever existed. The board: *"Read the category of the session's catalogue row. As
  // written it can never fire."*
  //
  // ⚠️ THE SESSION'S OWN `category` IS STILL READ FIRST, and that is not belt-and-braces: a
  // STORED plan from before the catalogue join may carry one, and ADR-018 kept the legacy path for
  // exactly that reason. 📐 0 live maintenance plans today (the board's M-measurement), so this is
  // latent either way and the fix is about the rule being able to fire at all.
  'INV-MAINT-NO-RACE-SPECIFIC': maint(plan => plan.weeks.flatMap(w => placedOf(w).filter(x => {
    const own = (x.session as unknown as { category?: string }).category ?? ''
    const row = catalogueRowFor(x.session as never, V1_SESSION_CATALOGUE)
    const c = own || (row as unknown as { category?: string } | null)?.category || ''
    return c === 'race_specific' || c === 'ultra_specific'
  }).map(({ day }) => ({ rule_id: 'INV-MAINT-NO-RACE-SPECIFIC' as RuleId, week: w.n, day, detail: 'a race-specific session' })))),
  // §75: no unresolved template token in a week's debrief, label or theme, or a session label.
  'INV-MAINT-NO-PLACEHOLDER-COPY': maint(plan => plan.weeks.flatMap(w => {
    // The finding names the FIELD and the TOKEN: the audit and the save refusal read this detail, and
    // "an unresolved token" told neither where to look (the old checker named both).
    const texts: [string, string | undefined][] = [
      ['coach_debrief', (w as unknown as { coach_debrief?: string }).coach_debrief], ['label', w.label], ['theme', w.theme],
      ...placedOf(w).map(x => [`sessions.${x.day}.label`, x.session.label] as [string, string | undefined]),
    ]
    return texts.flatMap(([field, t]) => {
      const token = t ? /\{\{[^}]*\}\}/.exec(t)?.[0] : undefined
      return token ? [{ rule_id: 'INV-MAINT-NO-PLACEHOLDER-COPY' as RuleId, week: w.n, day: null, detail: `week ${w.n}.${field} carries ${token}` }] : []
    })
  })),
  // §75 (Phase 3), §67: exactly the last PHASE3_LAST_WEEKS phase 2 weeks are marked for re-engagement, and no
  // restoration week is.
  'INV-MAINT-REENGAGEMENT-WINDOW': maint(plan => {
    const p2 = plan.weeks.filter(w => w.phase === 'maintenance_base')
    const from = Math.max(0, p2.length - M.PHASE3_LAST_WEEKS)
    const out: Raw[] = p2.flatMap((w, i) => !!w.reengagement !== (i >= from) ? [{ rule_id: 'INV-MAINT-REENGAGEMENT-WINDOW' as RuleId, week: w.n, day: null, detail: i >= from ? 'an unmarked window week' : 'a marked week outside the window' }] : [])
    for (const w of plan.weeks) if (w.phase === 'maintenance_restoration' && w.reengagement) out.push({ rule_id: 'INV-MAINT-REENGAGEMENT-WINDOW', week: w.n, day: null, detail: 'a marked restoration week' })
    return out
  }),
}
Object.assign(PREDICATES, BATCH_37)

// ─── BATCH 39 — TWO RULES THAT WERE HELD ON A REASON THAT DID NOT SURVIVE READING ──────────────
//
// 🔴 Both were on the 14-rule held list as *"the planner's delivered-volume and trimmable-room
// helpers"* — the record's own two EXAMPLES of producer dependence. **Neither depends on the
// planner.** `deliveredKm`, `longKmOf`, `runCountOf`, `meanPerSession` and `trimmableKm` are all
// defined INSIDE `lib/plan/invariants.ts`, four lines of arithmetic each over `sessionKmSelfPaced`
// and `GENERATION_CONFIG` — both of which this file already imports. Re-derived 2026-11-27 at the
// founder's request, the same way `5K10K-LR-PACE-CAP` was unheld on 2026-11-21 when `paceFromVdot`
// turned out to be the old checker's own local formula rather than planner code.
//
// 🔑 So they are written FRESH here, not shared: the sums below are this file's, and the agreement
// harness is what proves they match. The held list is a judgement, and it has now been wrong four
// times in the same direction — holding too much.

/** Every session's self-paced km. DELIVERED-RAMP sums ALL sessions (a rest or strength day prices
 *  to null and contributes 0); TAPER-DELIVERED-DEPTH excludes them by type. Copied as each is. */
const deliveredAllKm = (w: Week) =>
  Object.values((w.sessions ?? {}) as Record<string, Session | undefined>)
    .reduce((a, s) => a + (sessionKmSelfPaced(s) ?? 0), 0)

/** The §94 driver of a delivered ramp from `prev` to `w`, in the old checker's order: the long run first (more than
 *  `DELIVERED_RAMP_LR_ATTRIBUTION_PCT` of the rise), then a recorded §100 volume/quality-split trim on `prev`, then
 *  frequency (more runs, per-run km not rising past `DELIVERED_RAMP_FREQUENCY_PER_SESSION_MAX_RISE_PCT`). */
function deliveredRampDriver(plan: Plan, w: Week, prev: Week, absRiseKm: number): RampDriver {
  const longKm = (wk: Week) => sessionKmSelfPaced(Object.values((wk.sessions ?? {}) as Record<string, Session | undefined>)
    .find(s => s && isLongRun(s))) ?? 0
  const lrRiseKm = longKm(w) - longKm(prev)
  if (absRiseKm > 0 && (lrRiseKm / absRiseKm) * 100 > GENERATION_CONFIG.DELIVERED_RAMP_LR_ATTRIBUTION_PCT) return 'long_run'
  if ((plan.meta.rule_adjustments ?? []).some(a => a.rule === 'V1-volume-quality-split' && (a.weeks_affected ?? []).includes(prev.n))) {
    return 'trim_handforward'
  }
  const runs = (wk: Week) => Object.values((wk.sessions ?? {}) as Record<string, Session | undefined>)
    .filter(s => s && s.type !== 'rest' && s.type !== 'strength').length
  const prevRuns = runs(prev), nowRuns = runs(w)
  const prevMean = prevRuns > 0 ? deliveredAllKm(prev) / prevRuns : 0
  const nowMean = nowRuns > 0 ? deliveredAllKm(w) / nowRuns : 0
  const perRunRisePct = prevMean > 0 ? ((nowMean - prevMean) / prevMean) * 100 : 0
  if (nowRuns > prevRuns && perRunRisePct <= GENERATION_CONFIG.DELIVERED_RAMP_FREQUENCY_PER_SESSION_MAX_RISE_PCT) return 'frequency'
  return 'unattributed'
}

const BATCH_39: Partial<Record<RuleId, Predicate>> = {
  // §94 (§2), §100, §94 Am. 4: §2's weekly cap measured on the PLACED SESSIONS, not the volume
  // curve. The earlier delivered check was scoped to injury-history runners, so a healthy runner had
  // none — which is why §94 exists and is not a scope restriction.
  'INV-PLAN-DELIVERED-RAMP': (plan, { input, profile }) => {
    const capPct = GENERATION_CONFIG.MAX_WEEKLY_VOLUME_INCREASE_PCT
    // §94 Am. 9: every runner takes the derived rounding allowance, knee and shin included. Am. 7's wider base stays
    // with runners outside ADR-022's levers.
    const injuryOwned = hasVolumeCappedInjuryHistory(profile.injuries?.value ?? [])
    const runs = (w: Week) => Object.values((w.sessions ?? {}) as Record<string, Session | undefined>)
      .filter(s => (sessionKmSelfPaced(s) ?? 0) > 0).length
    const out: Raw[] = []
    for (let i = 1; i < plan.weeks.length; i++) {
      const w = plan.weeks[i], prev = plan.weeks[i - 1]
      if (w.n < 1 || prev.n < 1) continue                     // foundation: §57
      if (isDeloadWeek(w) || isDeloadWeek(prev)) continue     // §2 bounceback / DELOAD-IS-A-REDUCTION
      if (w.phase === 'taper' || w.type === 'race') continue  // a planned drop
      // §94 Am. 7 (`PEAK-JUMP-NO-CUTBACK-01`, 2026-12-10): the week after a §47 step-back is measured against the
      // week BEFORE the step-back, as §45 already does for the long run. Healthy runners only (§90 owns the injury
      // cohort). Never exempt outright: a rise above the pre-step-back week is still judged at the same cap. The
      // HIGHER of the two is the base: a step-back can trim only the long run and leave its week heavier, and
      // measuring against a lighter week before it would invent a spike (measured: 51 -> 73 notes on the first cut).
      const pre = !injuryOwned && prev.peak_stepback === true && i >= 2 && plan.weeks[i - 2].n >= 1 ? plan.weeks[i - 2] : null
      const base = pre && deliveredAllKm(pre) > deliveredAllKm(prev) ? pre : prev
      const now = deliveredAllKm(w), before = deliveredAllKm(base)
      // The runner's CURRENT volume is the floor: a week at or below what they already run is not a ramp.
      if (now <= (input.current_weekly_km ?? 0)) continue
      // ⚠️ NO `before > 0` GUARD, DELIBERATELY. The old checker divides unguarded, so a week rising
      // from a zero-priced previous week reads `Infinity%` and fires once the absolute rise clears
      // `DELIVERED_ABSOLUTE_FLOOR_KM`. My first cut added the guard and code review caught it: it is
      // an UNDECLARED NARROWING — the corpus cannot reach it, so the agreement harness was green on
      // a divergence with no register entry. A port agrees or it declares; it does not quietly tidy.
      const risePct = ((now - before) / before) * 100
      const absRiseKm = now - before
      // §94 Am. 6: the allowance is what rounding can actually move the rise by (`roundingAllowanceKm`), not 10 points.
      const allowanceKm = roundingAllowanceKm(runs(w), runs(base))
      if (absRiseKm > before * capPct / 100 + allowanceKm
        && absRiseKm > GENERATION_CONFIG.DELIVERED_ABSOLUTE_FLOOR_KM) {
        // The DRIVER (§94 Am. 1 / Am. 3, §45, §100). It never gates the finding. It lived only in the old
        // checker's message until ADR-027 B8 deleted that checker, so it is computed here, the one place now.
        const driver = deliveredRampDriver(plan, w, base, now - before)
        out.push({ rule_id: 'INV-PLAN-DELIVERED-RAMP', week: w.n, day: null,
          detail: `delivered +${risePct.toFixed(0)}% (${before.toFixed(1)}→${now.toFixed(1)} km) over §2's ${capPct}% cap, driver ${driver}`,
          ramp: { rise_pct: risePct, cap_pct: capPct, scope: 'week', driver } })
      }
    }
    return out
  },

  // §6: each taper week's DELIVERED volume sits at or below the delivered pre-taper week stepped
  // down by the distance's shallowest configured taper. The CURVE tapers faithfully; the delivered
  // sessions are what the runner does.
  'INV-PLAN-TAPER-DELIVERED-DEPTH': (plan, { input }) => {
    const taperWeeks = plan.weeks.filter(w => w.n > 0 && w.phase === 'taper' && w.type !== 'race')
    if (!taperWeeks.length) return []
    // ⚠️ Strength and rest EXCLUDED here and included in DELIVERED-RAMP above. Two readings of
    // "the week's volume" in one old file; the port keeps each rule's own.
    const weekKm = (w: Week) => Object.values((w.sessions ?? {}) as Record<string, Session | undefined>)
      .reduce((a, s) => a + (!s || s.type === 'strength' || s.type === 'rest' ? 0 : sessionKmSelfPaced(s) ?? 0), 0)
    // §6 Am. 2's lever order: easy runs only, never the §52 long run, never quality.
    const trimmableKm = (w: Week) => Object.values((w.sessions ?? {}) as Record<string, Session | undefined>)
      .reduce((a, s) => a + (!s || s.type !== 'easy' || isLongRun(s)
        ? 0 : Math.max(0, (sessionKmSelfPaced(s) ?? 0) - GENERATION_CONFIG.MIN_SESSION_DISTANCE_KM.easy)), 0)

    const firstTaperN = Math.min(...taperWeeks.map(w => w.n))
    const anchorWeek = plan.weeks.find(w => w.n === firstTaperN - 1)
    const anchorKm = anchorWeek ? weekKm(anchorWeek) : 0
    const distKey = raceDistanceKey(input.race_distance_km)
    const taperConfig = GENERATION_CONFIG.TAPER_BY_DISTANCE[distKey]
    const fullTaperWeeks = Math.max(1, GENERATION_CONFIG.TAPER_QUALITY_PER_WEEK[distKey].length - 1)
    if (!(anchorKm > 0) || !taperConfig) return []
    const shallowStepPct = (taperConfig.volume_reduction_pct
      * (GENERATION_CONFIG.LOW_VOLUME_TAPER_REDUCTION_FACTOR_PCT / 100)) / fullTaperWeeks
    const out: Raw[] = []
    for (const w of taperWeeks) {
      const step = w.n - firstTaperN + 1
      const ceiling = anchorKm * (1 - (shallowStepPct * step) / 100)
      const delivered = weekKm(w)
      const overshoot = delivered - ceiling
      if (overshoot <= 0) continue
      // The engine pass's own materiality gate, from the shared constant.
      if ((overshoot / anchorKm) * 100 < GENERATION_CONFIG.TAPER_DELIVERED_REANCHOR_MATERIAL_PCT) continue
      let longKm = 0
      for (const s of Object.values((w.sessions ?? {}) as Record<string, Session | undefined>)) {
        if (!s || !isLongRun(s)) continue
        longKm = Math.max(longKm, sessionKmSelfPaced(s) ?? 0)
      }
      // §52: the long run is never the lever, so the floor it imposes bounds what the week can give.
      const lrFloorKm = longKm > 0 ? longKm / (GENERATION_CONFIG.LONG_RUN_MAX_PCT_OF_WEEKLY / 100) : 0
      const legalRoom = Math.min(trimmableKm(w), Math.max(0, delivered - lrFloorKm))
      // No legal room to give means the depth is not this week's to fix — §34's honest residual.
      if (legalRoom < overshoot) continue
      out.push({ rule_id: 'INV-PLAN-TAPER-DELIVERED-DEPTH', week: w.n, day: null,
        detail: `taper week delivers ${delivered.toFixed(1)} km against a ${ceiling.toFixed(1)} km ceiling, with ${legalRoom.toFixed(1)} km of legal room` })
    }
    return out
  },
  // §3 Am. 2: a masters plan's longest run of consecutive loading weeks (not deload, taper or race) is at most
  // MASTERS_MAX_LOADING_RUN_WEEKS. Masters re-derived here from the age (an absent age counts, as §3 rules), not read
  // from the producer's predicate.
  'INV-PLAN-MASTERS-LOADING-RUN-BOUNDED': (plan, { input }) => {
    const age = input.age
    const masters = typeof age !== 'number' || !Number.isFinite(age) || age >= GENERATION_CONFIG.MASTERS_AGE_THRESHOLD
    // Road distances only, as the producer: the board measured road plans (§3 Am. 2).
    if (!masters || ['50K', '100K'].includes(raceDistanceKey(input.race_distance_km))) return []
    const max = GENERATION_CONFIG.MASTERS_MAX_LOADING_RUN_WEEKS
    let run = 0, longest = 0, at = 0
    for (const w of plan.weeks.filter(x => x.n >= 1).sort((a, b) => a.n - b.n)) {
      const loading = w.type !== 'deload' && w.type !== 'race' && w.phase !== 'taper'
      run = loading ? run + 1 : 0
      if (run > longest) { longest = run; at = w.n }
    }
    return longest > max ? [{ rule_id: 'INV-PLAN-MASTERS-LOADING-RUN-BOUNDED', week: at, day: null,
      detail: `${longest} loading weeks in a row, max ${max}` }] : []
  },
  // §6 Am. 3: no taper week's largest easy run (km) exceeds the previous week's largest. Read in KM: a minutes-only
  // re-price at a fixed distance is a pace change, not growth (the board's prototype: 6 such residuals, not violations).
  'INV-PLAN-TAPER-EASY-NON-INCREASING': (plan, { input }) => {
    // The producer's ruler: a duration-only easy or recovery run at the plan's easy pace (code review, 2026-12-10: the
    // band midpoint read a slow recovery band shorter than the producer did and fired on runs it had left alone).
    const e = easyMinPerKm(plan)
    const easyKm = (s: Session) => s.distance_km ?? (e != null && s.duration_mins != null ? s.duration_mins / e : sessionKmSelfPaced(s) ?? 0)
    const easyMax = (w: Week) => Math.max(0, ...Object.values((w.sessions ?? {}) as Record<string, Session | undefined>)
      .filter((s): s is Session => !!s && !isLongRun(s) && !isShakeout(s) && (s.type === 'easy' || s.type === 'recovery'))
      .map(easyKm))
    const tol = GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM
    // §9 wins: a run at the easy floor is not growth, whatever the week before carried.
    const floorKm = floors(input.longest_recent_run_km).easy + tol
    const out: Raw[] = []
    for (const w of plan.weeks.filter(x => x.n > 0 && x.phase === 'taper' && x.type !== 'race')) {
      const prev = plan.weeks.find(x => x.n === w.n - 1)
      if (!prev) continue
      const before = easyMax(prev), now = easyMax(w)
      if (before > 0 && now > before + tol && now > floorKm) out.push({ rule_id: 'INV-PLAN-TAPER-EASY-NON-INCREASING', week: w.n, day: null,
        detail: `taper easy run grew: ${now.toFixed(1)} km vs ${before.toFixed(1)} km the week before` })
    }
    return out
  },
}
Object.assign(PREDICATES, BATCH_39)

// ─── BATCH 40 — §28's THREE STRIDE RULES, UNBLOCKED BY A FOUNDER DECISION ──────────────────────
//
// ✅ 2026-11-27: the import gate now allows `strideCarrierDay` and `hasHillRestrictingInjury` from
// `neuromuscular.ts` BY NAME. Both are classifiers — "which day may carry strides", "is this chip on
// §21's restricted list" — questions with one right answer, the same class as `hasInjuryKeyword` and
// `normaliseDays`, which were already allowed. A second copy of a FACT is an opportunity to disagree
// about the fact, not a check on a decision. The module's placement and prescription functions stay
// out of reach: this is a named allowance, not the module.
//
// ⚠️ `hasStrideNote` is NOT shared and must not be. It reads `coach_notes` and deliberately does
// NOT read the label — the label arm was removed on 2026-09-19 because the enricher rewrites labels
// and a stripped NOTE under an intact label passed silently (ENRICH-STRIDES-01: 12 of 17 weeks of a
// live plan). Written here so the two checkers can disagree about the note.
const strideNoted = (s: Session | null | undefined): boolean => {
  if (!s) return false
  const notes = Array.isArray(s.coach_notes) ? s.coach_notes.join(' ') : String(s.coach_notes ?? '')
  return /strides/i.test(notes)
}

const BATCH_40: Partial<Record<RuleId, Predicate>> = {
  // §28, SIX ARMS. 🔴 My first cut ported ONE of them and the agreement harness reported 95
  // disagreements with DUPLICATE keys on the old side — which is what two arms firing in the same
  // week looks like. The rule is: from STRIDES_FIRST_WEEK, every non-deload non-race week carries a
  // stride note, on ONE run, on an EASY day, not the day before the long run, not the day after
  // quality, and never HILL strides the day after the long run (§28 Am. 3).
  'INV-PLAN-STRIDES-PRESENT': (plan, { input }) => {
    const raceWeekN = Math.max(0, ...plan.weeks.map(w => w.n))
    const out: Raw[] = []
    const R = 'INV-PLAN-STRIDES-PRESENT' as RuleId
    for (const w of plan.weeks) {
      if (w.n < GENERATION_CONFIG.STRIDES_FIRST_WEEK) continue   // also excludes foundation (n <= 0)
      if (w.type === 'deload' || w.n === raceWeekN) continue     // §28 exempts both
      const sessions = (w.sessions ?? {}) as Record<string, Session | undefined>
      const entries = Object.entries(sessions).filter(([, sn]) => !!sn) as [string, Session][]
      const stride = entries.filter(([, sn]) => strideNoted(sn))
      const longDay = entries.find(([, sn]) => isLongRun(sn))?.[0]
      const carrier = longDay
        ? strideCarrierDay(sessions as never, longDay as never, normaliseDays(input.days_cannot_train) as never)
        : null
      // No eligible carrier at all is STRIDES-NO-CARRIER's finding, not this one.
      if (stride.length === 0 && carrier === null) continue
      if (stride.length === 0) {
        out.push({ rule_id: R, week: w.n, day: carrier as VerifierDay, detail: `no stride note, and ${carrier} was eligible` })
        continue
      }
      // ⚠️ NO `day` on this arm, as the old checker pushes it — the finding is about the week.
      if (stride.length > 1) out.push({ rule_id: R, week: w.n, day: null, detail: `strides on ${stride.length} runs` })
      const [day, sn] = stride[0]
      const notes = Array.isArray(sn.coach_notes) ? sn.coach_notes.join(' ') : String(sn.coach_notes ?? '')
      // §28 Am. 3: the flat 4x20s is permitted the day after the long run; hills there are not —
      // eccentric loading on fatigued tissue.
      // 🔴 `isDayAfterLongRun` IS IMPORTED, AND MY FIRST CUT WROTE IT OUT HERE with the reason
      // "rather than widening the grant" — which code review showed was false twice over: the grant
      // WAS widened in the same commit (to `hasHillRestrictingInjury`, which nothing uses yet), and
      // that function's own docstring forbids re-deriving it by name (STRIDES-CHECKER-OWNER-01:
      // "writing it out twice would repeat the defect one function later"). The grant now names the
      // two classifiers actually used — `strideCarrierDay` and `isDayAfterLongRun`.
      if (longDay && isDayAfterLongRun(day as never, longDay as never) && /hill strides/i.test(notes))
        out.push({ rule_id: R, week: w.n, day: day as VerifierDay, detail: 'hill strides the day after the long run' })
      if (sn.type !== 'easy')
        out.push({ rule_id: R, week: w.n, day: day as VerifierDay, detail: `strides on a '${sn.type}' session` })
      const i = DAYS.indexOf(day as VerifierDay)
      const next = DAYS[i + 1], prev = DAYS[i - 1]
      const nextSn = next ? sessions[next] : undefined
      const prevSn = prev ? sessions[prev] : undefined
      if (nextSn && isLongRun(nextSn))
        out.push({ rule_id: R, week: w.n, day: day as VerifierDay, detail: 'strides the day before the long run' })
      if (prevSn && prevSn.type === 'quality')
        out.push({ rule_id: R, week: w.n, day: day as VerifierDay, detail: 'strides the day after quality' })
    }
    return out
  },

  // §28: a week with no eligible midweek easy run carries no neuromuscular stimulus at all. The
  // engine is CORRECT to decline — the gap is the runner's week, not the engine (STRIDES-CHECKER-OWNER-01).
  'INV-PLAN-STRIDES-NO-CARRIER': (plan, { input }) => {
    const raceWeekN = Math.max(0, ...plan.weeks.map(w => w.n))
    const out: Raw[] = []
    for (const w of plan.weeks) {
      if (w.n < GENERATION_CONFIG.STRIDES_FIRST_WEEK) continue
      if (w.type === 'deload' || w.n === raceWeekN) continue
      const entries = Object.entries((w.sessions ?? {}) as Record<string, Session | undefined>)
        .filter(([, sn]) => !!sn) as [string, Session][]
      if (entries.some(([, sn]) => strideNoted(sn))) continue
      const longDay = entries.find(([, sn]) => isLongRun(sn))?.[0]
      const carrier = longDay
        ? strideCarrierDay(w.sessions as never, longDay as never, normaliseDays(input.days_cannot_train) as never)
        : null
      if (carrier !== null) continue
      out.push({ rule_id: 'INV-PLAN-STRIDES-NO-CARRIER', week: w.n, day: null,
        detail: 'no §28-eligible stride carrier in the week' })
    }
    return out
  },

  // §28: a BEGINNER's eligible carrier day must actually carry the stride note. 🔴 C1's reading —
  // "beginner" is the RUNNER's STRUCTURAL level, not the plan's label for it.
  'INV-PLAN-BEGINNER-NEUROMUSCULAR': (plan, ctx) => {
    const { input } = ctx
    // 🔴 THE ZEROED-FIELD GUARD, AND DROPPING IT WOULD HAVE CORRUPTED THE CUT-OVER FIGURE.
    // `fitnessFromVolume(0, 0)` is `beginner`, and `validateReshapedPlan` reconstructs a pre-PV2-A
    // plan with BOTH volume fields at 0 — so the profile reads `beginner` for a runner we know
    // nothing about. The old checker self-skips there (`structuralLevelForCheck` returns
    // `undefined`), and its own docstring names this rule as the one with no such guard.
    //
    // ⚠️ My first cut gated on `levelStructural(ctx)` alone. Code review probed it: on a
    // `storedPlanInput`-reconstructed legacy plan the old checker is silent and the port fires a
    // warn per eligible build week — and the nightly shadow runs every live plan with none of §28's
    // rules in `skipped_by('stored')`, so those warns would land in `plans_strict_only`, the
    // cut-over number, with `levelMismatch` unable to flag them (it reads the INTENSITY axis).
    // **Absence must not be written as a value.**
    //
    // 🔑 The guard reads the INPUT's volume signal, not the plan's label: C1 deleted the label
    // chain deliberately, and "this runner has no recorded volume" is a different question from
    // "what level does the plan claim".
    const hasVolumeSignal = (input.current_weekly_km ?? 0) > 0 || (input.longest_recent_run_km ?? 0) > 0
    if (!hasVolumeSignal) return []
    if (levelStructural(ctx) !== 'beginner') return []
    const blocked = normaliseDays(input.days_cannot_train)
    const out: Raw[] = []
    // ⚠️ `'sun'` when no long run is found, exactly as the old checker falls back — a week with no
    // long run still has a carrier question, and defaulting elsewhere would change which day is asked.
    const longDayOf = (w: Week): string => {
      for (const d of DAYS) {
        const sess = (w.sessions as Record<string, Session | undefined>)?.[d]
        if (sess && isLongRun(sess)) return d
      }
      return 'sun'
    }
    for (const w of plan.weeks.filter(x => x.n > 0 && x.type !== 'race' && x.phase !== 'taper')) {
      if (w.n < GENERATION_CONFIG.STRIDES_FIRST_WEEK) continue
      if (w.type === 'deload') continue
      const carrier = strideCarrierDay(w.sessions as never, longDayOf(w) as never, blocked as never)
      if (!carrier) continue
      if (strideNoted((w.sessions as Record<string, Session | undefined>)?.[carrier as string])) continue
      // 🔴 `warn`, NOT the catalogue's `hard`, and the old checker documents why at length: a
      // PRE-EXISTING §28 ORDERING GAP, not a beginner problem. §28 places the note in step 4 of
      // `buildWeekSessions` and `applyWeekdayMinsCap` runs in step 5 and can CONVERT a quality
      // session to easy — a run that becomes eligible after the cap has run is never offered
      // strides. ⚠️ My first cut took the severity from the catalogue's `kind` and the agreement
      // harness reported **171 disagreements that were ALL severity** (same weeks, same days,
      // `warn` against `error`), which is the conditional-severity shape batch 20 and
      // `HEADER-PACE-MATCHES-WORK` already hit. The rule's OTHER arm is a genuine error, so the
      // catalogue keeps the stricter `hard` plus a `severity_note` naming the condition.
      out.push({ rule_id: 'INV-PLAN-BEGINNER-NEUROMUSCULAR', week: w.n, day: carrier as VerifierDay,
        detail: 'beginner carrier day has no stride note', severity: 'warn' })
    }
    // 🔴 THE SECOND HALF, AND MY FIRST CUT PORTED ONLY THE FIRST — 38 disagreements remained after
    // the severity was fixed. §28 Am. 1's whole safety argument is that strides are COACH NOTES ON
    // EASY RUNS, so a beginner's `QUALITY_SESSIONS_PER_WEEK_MAX` of 0 cannot be breached BY
    // CONSTRUCTION. A note on a quality-typed session silently ends that argument and the beginner
    // acquires quality through a door nobody watches — hence `error`, and hence EVERY week rather
    // than the build weeks the first half walks.
    for (const w of plan.weeks) {
      for (const [day, sn] of Object.entries((w.sessions ?? {}) as Record<string, Session | undefined>)) {
        if (!sn || !strideNoted(sn)) continue
        if (sn.type !== 'quality' && sn.type !== 'hard') continue
        out.push({ rule_id: 'INV-PLAN-BEGINNER-NEUROMUSCULAR', week: w.n, day: day as VerifierDay,
          detail: `stride note on a '${sn.type}' session`, severity: 'error' })
      }
    }
    return out
  },
}
Object.assign(PREDICATES, BATCH_40)

/**
 * ── BATCH 41 — FOUR OF THE TEN HELD RULES, AND NONE OF THEM NEEDED A PERMISSION ──────────────────
 *
 * `HELD-RULE-DERIVE-01` (2026-12-04). B3's exit is *"the verifier PLUS these N old checks, named in
 * the founder's sign-off"*, and the list stood at 10 with five entries carrying **no recorded
 * reason at all**. Re-derived mechanically — each rule's real dependency set out of
 * `lib/plan/invariants.ts`, compared against what this file already imports:
 *
 *   · `BUILD-ONE-VO2MAX`, `RACE-SPECIFIC-LONG-RUN`, `RACE-WEEK-SHARPENING` — needed **NOTHING**
 *     this module does not already import.
 *   · `INJURY-NO-HILLS` — needed `hasHillRestrictingInjury`, from a module two of whose names are
 *     already imported, and **which the founder granted BY NAME on 2026-11-25.** ADR-027 records
 *     that grant going unused: *"an allowed name with no call site is a permission nobody checked"*.
 *
 * 🔴 **ADR-027 SAID "6 ARE GENUINELY STRUCTURAL"; THE MEASUREMENT SAYS ONE** (`STAGED-DOOR-RATIO`,
 * which calls `raceBlockVerdict` to regenerate the block — the producer checking itself, as its own
 * docblock admits). That sentence was written when the list was 12, so it was stale by construction.
 * ⚠️ **This is the FIFTH time re-deriving has shrunk the list**, which is the point ADR-027 already
 * makes in terms: *"a held rule's stated reason is a judgement."*
 *
 * ── WHAT THIS DOES NOT PROVE, stated here rather than discovered later ───────────────────────────
 * ⚠️ All four fire **0 times across 6,164 `targetedGrid` plans** (`RUNWALK-SHORTDIST-SCOPE`, still
 * held, is the only one of the ten that fires at all: once). **That is what a healthy engine looks
 * like and it is NOT evidence these ports are correct** — an invariant is meant to be silent, so
 * silence cannot tell a working rule from a dead one. Agreement with the old checker is proven by
 * `verifierAgreement.test.ts`; wakeability by `invariantLiveness`, which already proves all four.
 */
const BATCH_41: Partial<Record<RuleId, Predicate>> = {
  // §5 Am. 3: build carries at most ONE VO2max exposure.
  //
  // COUNTED AS EXPOSURES, NOT WEEKS — §5's own reasoning: the hazard is how many times the runner
  // meets the stimulus, so two VO2max sessions inside one build week are two exposures. Deloads and
  // race weeks are excluded the same way the engine excludes them when placing quality, so a deload
  // carrying no quality can neither mask nor inflate a count.
  //
  // ⚠️ Derived through `classifyStimulus` — INV-CLASS's single owner, and the same derivation
  // `INV-PLAN-VO2MAX-ONSET` uses, so §5's two arms cannot disagree about what a VO2max session is.
  'INV-PLAN-BUILD-ONE-VO2MAX': plan => {
    const exposures = plan.weeks
      .filter(w => w.phase === 'build' && w.type !== 'race' && w.type !== 'deload')
      .flatMap(w => Object.values(w.sessions ?? {})
        .filter((sn): sn is Session => !!sn && sn.type === 'quality' && classifyStimulus(sn) === 'vo2max')
        .map(() => w.n))
    return exposures.length > 1
      ? [{ rule_id: 'INV-PLAN-BUILD-ONE-VO2MAX', week: exposures[1]!, day: null,
           detail: `${exposures.length} VO2max exposures in build (weeks ${exposures.join(', ')})` }]
      : []
  },

  // §25: a time-targeted HM or marathon carries at least one peak long run with a race-pace finish.
  //
  // ⚠️ `lr_segment_pace` IS THE SIGNAL, and the label arm is a FALLBACK FOR LEGACY PLANS ONLY. The
  // ruling that added that field put the reason plainly: *"nothing machine-readable held it, so no
  // invariant could check it."* The old checker was left on the label and it cost a real trial
  // user — on 2026-09-26 the enricher renamed a peak long run, this fired with a plan-level week,
  // `ENRICH-PARTIAL-01` could not attribute it, and **the runner lost AI coaching on all 16
  // weeks**: once in 33 enrichment failures, and the only full revert. Dropping the label arm would
  // fire on every plan generated before the stamp existed, which is the same reason
  // `classifyStimulus` keeps a heuristic of its own.
  //
  // ⚠️ IT READS `goal_pace_withheld`, NOT merely `time_target`. Past the goal-pace reachability
  // line the principle EXPECTS no goal-pace work, so a withheld goal is not a breach — the idiom
  // `INV-PLAN-PEAK-RACE-SPECIFIC-REACHED` already uses.
  //
  // ⚠️ THE SECTION NUMBERS FOR THE TWO RULINGS ABOVE ARE DELIBERATELY NOT WRITTEN HERE.
  // `verifierComments.test.ts` allows a predicate's comment to cite only this rule's own
  // `principle_ref` and `related_refs`, and the catalogue gives this rule one §. Naming the field
  // and the ruling instead keeps the catalogue the single owner of the § mapping; whether those two
  // belong in `related_refs` is a doctrine call, not a convenience for this comment.
  'INV-PLAN-RACE-SPECIFIC-LONG-RUN': (plan, { input, profile }) => {
    const key = raceDistanceKey(input.race_distance_km)
    if (profile.race.goal !== 'time_target' || plan.meta.goal_pace_withheld != null) return []
    if (key !== 'HM' && key !== 'MARATHON') return []
    const peakWeeks = plan.weeks.filter(w => w.phase === 'peak' && w.type !== 'deload')
    const peakLongRuns = peakWeeks.flatMap(w =>
      Object.values(w.sessions ?? {}).filter((s): s is Session => !!s && isLongRun(s)))
    if (!peakLongRuns.length) return []
    const raceSpecific = peakLongRuns.some(s => {
      if (s.lr_segment_pace) return true
      const l = (s.label ?? '').toLowerCase()
      return l.includes('pace') || l.includes(' mp') || l.startsWith('mp')
    })
    // ⚠️ A REAL WEEK, NEVER 0. Weeks are 1-indexed, so a plan-level week on this code escalates to a
    // FULL enrichment revert — which is exactly how one finding took down fifteen innocent weeks'
    // copy. The first peak week is where the missing session belongs and it is knowable here.
    return raceSpecific ? [] : [{ rule_id: 'INV-PLAN-RACE-SPECIFIC-LONG-RUN',
      week: peakWeeks[0]!.n, day: null,
      detail: `0 of ${peakLongRuns.length} peak long runs race-specific` }]
  },

  // §21: a runner with hill-restricting injury history gets no hill session in ANY phase.
  //
  // ⚠️ PEAK IS NOT EXEMPT. §21's peak reintroduction is gated on a symptom-free build that is not
  // wired, so the gate does not exist and the exemption cannot apply yet.
  //
  // 🔑 C1: injuries come from the RUNNER. `profile.injuries` is `stated(input.injury_history)` —
  // verified identical at `buildRunnerProfile.ts:194`, so this cannot disagree with the old arm.
  //
  // ⚠️ `hasHillRestrictingInjury` is the SHARED OWNER of §21's predicate, not a fourth copy of it —
  // and the reason is recorded: a checker that re-derives the producer's predicate cannot catch the
  // producer being wrong, and here it could not catch the producer being SILENT, because the
  // beginner hill-stride pass never consulted the list at all.
  //
  // ⚠️ Structural first via `catalogueRowFor` (ADR-018's join owner, where the old arm hand-rolled a
  // `V1_SESSION_CATALOGUE.find`), label second — SC-09/D-17: the enricher rewrites labels, so a
  // renamed hill session would slip past a label-only test.
  'INV-PLAN-INJURY-NO-HILLS': (plan, ctx) => {
    if (!hasHillRestrictingInjury(injuriesOf(ctx))) return []
    return plan.weeks.filter(governed).flatMap(w => running(w).flatMap(({ day, session: s }) => {
      const m = catalogueRowFor(s, V1_SESSION_CATALOGUE)?.main_set_structure as {
        terrain?: string; blocks?: Array<{ steps?: Array<{ terrain?: string }> }>
      } | undefined
      const structural = !!m && (m.terrain === 'hills'
        || (m.blocks ?? []).some(b => (b.steps ?? []).some(st => st.terrain === 'uphill' || st.terrain === 'downhill')))
      return structural || (s.label ?? '').toLowerCase().includes('hill')
        ? [{ rule_id: 'INV-PLAN-INJURY-NO-HILLS' as RuleId, week: w.n, day,
             detail: `hill session in ${w.phase} phase on hill-restricting injury history` }]
        : []
    }))
  },

  // §26: race week permits sharpening reps at race pace and shakeouts. Tempo, threshold,
  // progression, hill and VO2max work are banned.
  //
  // 🔴 REWRITTEN STRUCTURALLY, AND THE OLD ARM'S DEFECT IS THE REASON (`HELD-RULE-DERIVE-01`).
  // `lib/plan/invariants.ts` matches `session.label` against a seven-word list
  // (`tempo|threshold|cruise|progression|hill|vo2max|vo2 max`). 📐 **Measured per row: 12 of 31
  // catalogue rows are banned by the new arm and permitted by the old, 0 the reverse; SIX are
  // `threshold`/`vo2max` work** — `tempo_over_under`, `threshold_mile_repeats`, `threshold_pyramid`,
  // `cv_intervals`, `intervals_30_30` ("Thirty-thirty") and `intervals_rolling` ("Rolling reps").
  // ⚠ **This said FOUR until code review re-counted it**: my filter ran over the names I EXPECTED,
  // so the two rows named neither "VO2max" nor "interval" escaped a name-matching measurement of a
  // name-matching defect. This is the SC-09/D-17 defect the rule thirty lines below it in
  // that same file documents and fixed: *"the label test held while every VO2max session was called
  // '… VO2max'; `hill_reps` is vo2max work labelled 'Hill reps — 45s'."*
  //
  // ⚠️ **IT IS INERT TODAY AND THAT IS WHY THIS IS A REWRITE RATHER THAN AN INCIDENT.** 📐 **0
  // `type: 'quality'` sessions in any race week across 6,164 `targetedGrid` plans** — re-measured
  // here rather than inherited from B10, which found the same on a different corpus. So porting the
  // label arm faithfully would have ported a dead check WITH its defect.
  //
  // 🔑 THE PERMITTED SET IS NAMED, NOT THE BANNED ONE. §26 permits two things, so the test is
  // membership of the permitted set — which makes a NEW catalogue row banned by default instead of
  // permitted by a word nobody thought to add. That asymmetry is the whole lesson of the six rows.
  // `strides` is permitted because §26's "short sharpening reps" is what a stride IS; `race_pace`
  // because the principle names it. ⚠️ An UNCLASSIFIABLE session (`classifyStimulus` → null) is
  // NOT treated as permitted: unknown is not a pass, and a quality session in race week that no
  // classifier recognises is precisely the case worth seeing.
  //
  // 🔴 NO `isShakeout` EXEMPTION, AND I ADDED ONE AND THE HARNESS TOOK IT BACK OFF ME. §26 names
  // shakeouts in its permitted set, so exempting them read as faithful to the principle. Measured:
  // disagreements went **44 → 66**, and the new ones were LOSSES — the agreement battery's 'tempo
  // work in race week' mutation plants `label: 'Threshold tempo'` on a donor easy session, and when
  // that donor was shakeout-shaped the exemption swallowed planted prohibited work the old label arm
  // caught. 🔑 **The permission is already satisfied by the POPULATION, not by an exemption**: a real
  // shakeout is `type: 'easy'` and this predicate only inspects `type: 'quality'`, so no shakeout can
  // reach the test and the only thing an exemption could ever match is a session mislabelled as both.
  // Reasoning from the principle's words gave the wrong code; the measurement gave the right one.
  //
  // RACE-WEEK-LONG-RUN-GAP-01: the second arm is §26's other half, "long runs above 50% of peak long run distance are
  // prohibited in race week". A long run is `type: 'easy'`, so the quality arm cannot see it. Every run is priced in km, a
  // timed one at its own pace or the plan's easy pace; a race-week run with no length fires.
  //
  // §26 Am. 1 (RACE-WEEK-SEVEN-DAYS-01): the third arm counts DAYS, across the week boundary. In the last
  // `NO_LONG_RUN_DAYS_BEFORE_RACE` a long run may not pass half the longest, nor §30's shakeout cap until the furthest one.
  // The furthest day's half is a WARNING: it is a share of the longest run, so easing that run weeks earlier would otherwise
  // turn this one into an error and refuse the easing.
  'INV-PLAN-RACE-WEEK-SHARPENING': (plan, ctx) => {
    const easy = easyMinPerKm(plan) ?? pricingEasyPace(plan, ctx)
    const kmOf = (s: Session) =>
      s.distance_km == null && s.duration_mins == null ? null : sessionKmSelfPaced(s, easy) ?? sessionKm(s, easy)
    const longest = Math.max(0, ...plan.weeks.filter(w => w.type !== 'race').flatMap(w =>
      running(w).filter(({ session: s }) => isLongRun(s)).map(({ session: s }) => kmOf(s)).filter(km => km != null)))
    const maxKm = longest * GENERATION_CONFIG.RACE_WEEK_LONG_RUN_MAX_PCT_OF_PEAK / 100
    const tooClose = plan.weeks.flatMap((raceWeek, k) => {
      const raceIdx = DAYS.findIndex(d => raceWeek.sessions?.[d]?.type === 'race')
      if (raceIdx < 0) return []
      return [raceWeek, plan.weeks[k - 1]].filter(Boolean).flatMap((w, back) => running(w).flatMap(({ day, session: s }): Raw[] => {
        const before = raceIdx + 7 * back - DAYS.indexOf(day)
        if (DAYS.indexOf(day) < 0 || before < 1 || before > GENERATION_CONFIG.NO_LONG_RUN_DAYS_BEFORE_RACE || !isLongRun(s)) return []
        const km = kmOf(s), mins = s.duration_mins ?? (km == null || easy == null ? null : km * easy)
        const over = before < GENERATION_CONFIG.NO_LONG_RUN_DAYS_BEFORE_RACE
          ? mins == null || mins > GENERATION_CONFIG.RACE_WEEK_SHAKEOUT_MAX_MINS
          : w !== raceWeek && (km == null || r2(km) > r2(maxKm))   // race week's own half is the arm below
        const near = before < GENERATION_CONFIG.NO_LONG_RUN_DAYS_BEFORE_RACE
        const size = near ? mins : km
        const detail = `a long run of ${size == null ? 'unknown' : r2(size)} ${near ? 'min' : 'km'}, ${before} days before the race; the most is ${near ? GENERATION_CONFIG.RACE_WEEK_SHAKEOUT_MAX_MINS : r2(maxKm)}`
        return over ? [{ rule_id: 'INV-PLAN-RACE-WEEK-SHARPENING', week: w.n, day, detail, breach: [size ?? Infinity, -before],
          severity: before < GENERATION_CONFIG.NO_LONG_RUN_DAYS_BEFORE_RACE ? 'error' as const : 'warn' as const }] : []
      }))
    })
    return tooClose.concat(plan.weeks.filter(w => w.type === 'race').flatMap(w =>
      running(w).flatMap(({ day, session: s }): Raw[] => {
        const fire = (detail: string) => [{ rule_id: 'INV-PLAN-RACE-WEEK-SHARPENING' as RuleId, week: w.n, day, detail }]
        if (s.type === 'quality') {
          const stim = classifyStimulus(s)
          return stim === 'race_pace' || stim === 'strides' ? [] : fire(`race week prescribes '${stim ?? 'unclassifiable'}' work`)
        }
        if (s.type === 'race' || !isLongRun(s)) return []
        const km = kmOf(s)
        return km == null || r2(km) > r2(maxKm)
          ? fire(`race week carries a long run of ${km == null ? 'unknown' : r2(km)} km; the most is ${r2(maxKm)}`) : []
      })))
  },
}
Object.assign(PREDICATES, BATCH_41)

/**
 * ── BATCH 42 — THE LAST FIVE ONE-DEPENDENCY HELD RULES (`HELD-RULE-DERIVE-02`, 2026-12-04) ────────
 *
 * Each needed ONE call: is the named helper a classifier/rule-data reader (allowed by name, like
 * `hasInjuryKeyword`) or a producer decision (derived here)? Architect's calls, recorded in ADR-027:
 *
 *   · `COPY-MATCHES-SESSIONS` — the copy-claim reader (`lib/plan/copyClaims.ts`, extracted for this)
 *     and `weekIntensityFlags`/`isOverloadWeek` are CLASSIFIERS over the plan's own copy and session
 *     types: allowed by name.
 *   · `SURPLUS-IN-PLAN` — `planWeekCap` is §17's declared bound (rule data) and `calendarWeeksBetween`
 *     is the date owner beside the already-allowed `calendarDaysBetween`: allowed by name.
 *   · `BASE-BUILD-RATIO` — `assessBaseBuild` is the REFUSAL's own computation, a producer decision:
 *     derived here from `startVolume` (this module's own) and `GENERATION_CONFIG`.
 *   · `RUNWALK-PRESCRIBED-WHEN-UNREADY`, `RUNWALK-SHORTDIST-SCOPE` — `runWalkPlan` owns the
 *     PRESCRIPTION, a producer decision: derived here from the config and L1's structural level.
 */
const BATCH_42: Partial<Record<RuleId, Predicate>> = {
  // §27/§41: copy that names a session type or claims an overload must be true of THIS week.
  'INV-PLAN-COPY-MATCHES-SESSIONS': plan => plan.weeks.filter(w => governed(w) && w.phase !== 'foundation').flatMap(w => {
    const out: Raw[] = []
    const copy = withoutNonClaimClauses(`${(w.label ?? '').toLowerCase()} | ${(w.theme ?? '').toLowerCase()}`)
    const { hasQuality, hasBenchmark } = weekIntensityFlags({
      sessions: Object.fromEntries(running(w).map(({ day, session }) => [day, session])), weekly_km: w.weekly_km,
    } as Pick<Week, 'sessions' | 'weekly_km'>)
    const claims: Array<[RegExp, boolean, string]> = [
      [COPY_CLAIMS_INTENSITY_NAMED, hasQuality || hasBenchmark, 'an intensity session'],
      [COPY_CLAIMS_INTENSITY_IMPLIED, hasQuality, 'an intensity session'],
      [COPY_CLAIMS_HARD, hasQuality || hasBenchmark, 'a hard session'],
      [/benchmark|time trial/, hasBenchmark, 'a benchmark session'],
    ]
    const broken = claims.find(([re, ok]) => re.test(copy) && !ok)
    if (broken) out.push({ rule_id: 'INV-PLAN-COPY-MATCHES-SESSIONS', week: w.n, day: null, detail: `copy needs ${broken[2]}` })
    const prior = plan.weeks.slice(0, plan.weeks.indexOf(w)).reverse().find(p => p.type !== 'deload')
    // ENRICH-PEAK-CLAIM-01: the phrase itself, not a reading of the sentence. The prompt forbids it off the peak even as
    // a pointer ("comes in week 14"); five review rounds found no regex that tells a pointer from a claim both ways.
    // RAW copy, not `copy`: the intensity reader drops a clause like "highest volume week, no intervals" (review).
    const claimsPeak = /highest volume|fitness is built/.test(`${w.label ?? ''} | ${w.theme ?? ''}`.toLowerCase())
    if (claimsPeak && prior && !isOverloadWeek(w, plan.weeks)) {
      out.push({ rule_id: 'INV-PLAN-COPY-MATCHES-SESSIONS', week: w.n, day: null,
        detail: `overload claimed at ${w.weekly_km}km against ${prior.weekly_km}km` })
    } else if (claimsPeak) {
      // Claim 4a: the peak is a claim about the PLAN (ENRICH-PEAK-CLAIM-01). Enriched copy reaches this arm; rule copy
      // is demoted before it. Re-derived here, not imported from the producer's `outVolumedByAnotherMainWeek`.
      const top = plan.weeks.filter(x => x !== w && x.n >= 1 && x.type !== 'race' && x.type !== 'deload')
        .reduce<Week | null>((a, b) => (!a || b.weekly_km > a.weekly_km ? b : a), null)
      // No other week's km in the detail: the reshape fingerprint keys on it, so a reshape of the bigger week would
      // read this inherited finding as new and be refused (code review).
      if (top && top.weekly_km > w.weekly_km) out.push({ rule_id: 'INV-PLAN-COPY-MATCHES-SESSIONS', week: w.n, day: null,
        detail: `volume peak claimed at ${w.weekly_km}km under a bigger week` })
    }
    return out
  }),

  // §111: for marathon and ultra, delivered peak / the volume the engine STARTS from is capped.
  'INV-PLAN-BASE-BUILD-RATIO': (plan, { input }) => {
    if (input.race_distance_km < GENERATION_CONFIG.BASE_BUILD_RATIO_MIN_DISTANCE_KM) return []
    // The race week is not a training peak; foundation weeks are pre-plan.
    const main = plan.weeks.filter(w => w.phase !== 'foundation' && w.n > 0 && w.type !== 'race')
    const peak = (main.length ? main : plan.weeks).reduce((mx, w) => Math.max(mx, w.weekly_km ?? 0), 0)
    if (peak <= 0) return []
    const start = startVolume(input)
    const ratio = start > 0 ? peak / start : Infinity
    return ratio > GENERATION_CONFIG.MAX_BASE_BUILD_RATIO
      ? [{ rule_id: 'INV-PLAN-BASE-BUILD-RATIO', week: PLAN, day: null,
           detail: `peak ${peak}km is ${ratio === Infinity ? '∞' : ratio.toFixed(1)}x a ${start}km start` }]
      : []
  },

  // §97 + Am.: surplus weeks belong INSIDE the plan, which may not run past §17's bound.
  'INV-PLAN-SURPLUS-IN-PLAN': (plan, { input }) => {
    const out: Raw[] = []
    const cap = planWeekCap(input.race_distance_km)
    const mainWeeks = plan.weeks.filter(w => w.n >= 1).length
    const foundation = plan.weeks.filter(w => w.n <= 0).length
    const start = plan.meta.plan_start, race = input.race_date
    const calendarBound = !!start && !!race && mainWeeks >= calendarWeeksBetween(start, race) + 1
    if (foundation > 0 && input.foundation_decision !== 'add' && !(mainWeeks >= cap || calendarBound)) {
      out.push({ rule_id: 'INV-PLAN-SURPLUS-IN-PLAN', severity: 'warn', week: PLAN, day: null,
        detail: `${foundation} foundation week(s) with the plan at ${mainWeeks} of ${cap}` })
    }
    if (mainWeeks > cap) {
      out.push({ rule_id: 'INV-PLAN-SURPLUS-IN-PLAN', severity: 'error', week: PLAN, day: null,
        detail: `${mainWeeks} weeks against a bound of ${cap}` })
    }
    return out
  },

  // §117 Am. 5/8: a beginner finish-goal runner whose longest run is under the bar is told to run-walk.
  'INV-PLAN-RUNWALK-PRESCRIBED-WHEN-UNREADY': (plan, ctx) => {
    if (plan.meta.run_walk_prescribed) return []
    const { input } = ctx
    const inScope = GENERATION_CONFIG.RUNWALK_INSTRUCTION_RACE_KEYS.includes(raceDistanceKey(input.race_distance_km))
    const unready = input.after_walk_run_start === true || (inScope && runWalkUnderBar(ctx))
    return unready ? [{ rule_id: 'INV-PLAN-RUNWALK-PRESCRIBED-WHEN-UNREADY', week: PLAN, day: null,
      detail: `longest run ${String(input.longest_recent_run_km)}km, no run-walk prescription` }] : []
  },

  // §135 (WIZARD-ADJUSTED-FOR-YOU-01): every "because of you" stamp is true of this runner. A stamp
  // the runner reads as a fact about their answers must name an age they gave and an injury they
  // listed, and the rule it names must be one their answer triggers. Whether the rule CHANGED the
  // plan is the producer's counterfactual: `no_hills` and `masters_recovery` are held against a twin by
  // `planAdjustments.test.ts`; `weekly_cap`'s is the same volume request without the cap, inside the planner,
  // and is NOT twin-tested.
  'INV-PLAN-ADJUSTMENT-STAMP-TRUE': (plan, ctx) => (plan.meta.adjustments ?? []).flatMap(a => {
    const bad = (why: string) => [{ rule_id: 'INV-PLAN-ADJUSTMENT-STAMP-TRUE' as RuleId, week: PLAN, day: null, detail: `${a.kind}: ${why}` }]
    if (a.kind === 'masters_recovery') {
      const age = ctx.input.age
      if (typeof age !== 'number' || !(age >= GENERATION_CONFIG.MASTERS_AGE_THRESHOLD)) return bad(`age ${String(age)} is not ${GENERATION_CONFIG.MASTERS_AGE_THRESHOLD} or over`)
      return a.recovery_weeks > a.standard_recovery_weeks ? [] : bad('no recovery week added')
    }
    const history = injuriesOf(ctx)
    if (a.injuries.length === 0 || a.injuries.some(i => !history.includes(i.toLowerCase()))) return bad(`names ${a.injuries.join(', ') || 'no injury'}, not in the runner's history`)
    if (a.kind === 'no_hills') return hasHillRestrictingInjury(a.injuries) ? [] : bad('not a hill-restricting injury')
    return hasVolumeCappedInjuryHistory(a.injuries) ? [] : bad('not a volume-capped injury')
  }),

  // §117 Am. 8's own residual: the half is in nobody's scope, so the same runner there is COUNTED.
  'INV-PLAN-RUNWALK-SHORTDIST-SCOPE': (plan, ctx) =>
    !plan.meta.run_walk_prescribed && raceDistanceKey(ctx.input.race_distance_km) === 'HM' && runWalkUnderBar(ctx)
      ? [{ rule_id: 'INV-PLAN-RUNWALK-SHORTDIST-SCOPE', week: PLAN, day: null,
           detail: `half-marathon finish-goal beginner, longest run ${String(ctx.input.longest_recent_run_km)}km` }]
      : [],
}
Object.assign(PREDICATES, BATCH_42)

/** Error rules a STORED plan only warns on: the producer can satisfy them, an adjustment to an old plan cannot. */
// ENRICH-LR-SEGMENT-NOTE-01 (code review): §25's note is authored by the producer and re-attached by the enrichment
// merge; an adjustment cannot re-author it, and four `planAdjustment` reshapes replace a long run's notes while keeping
// its segment stamp. Strict at generation and enrichment, a warning on a stored plan, so a runner's trim is never
// refused over a note (whether those reshapes should keep the finish is filed: RESHAPE-LR-SEGMENT-NOTE-01).
const STORED_WARN: ReadonlySet<RuleId> = new Set<RuleId>(['INV-PLAN-TUNE-UP-CALLOUT', 'INV-PLAN-EFFORT-DISTANCE-FITS-DURATION',
  'INV-PLAN-TENDON-ONSET-EASY-HELD', 'INV-PLAN-LR-RACE-SEGMENT-PCT'])

const BATCH_43: Partial<Record<RuleId, Predicate>> = {
  // §40b Am. 5: an effort-governed session's stated distance, less one rounding step, is coverable inside its own
  // duration at the plan's easy pace. Read from the plan (its own easy runs, else the verifier's pricing pace from the
  // plan's anchors or the level's fallback; the row by its stamp), never from the producer's arithmetic. A session
  // missing either number is not judged.
  'INV-PLAN-EFFORT-DISTANCE-FITS-DURATION': (plan, ctx) => {
    const easy = easyMinPerKm(plan) ?? pricingEasyPace(plan, ctx)
    if (easy == null) return []
    const slack = GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM
    return plan.weeks.flatMap(w => daysOf(w).flatMap(({ day, session: s }) => {
      if (!s || s.distance_km == null || s.duration_mins == null) return []
      if (!isEffortGovernedRow(catalogueRowFor(s))) return []
      const needs = (s.distance_km - slack) * easy
      return needs > s.duration_mins ? [{ rule_id: 'INV-PLAN-EFFORT-DISTANCE-FITS-DURATION' as RuleId, week: w.n, day,
        detail: `${s.distance_km} km needs ${needs.toFixed(0)} min at easy pace, the session lasts ${s.duration_mins}` }] : []
    }))
  },
}
Object.assign(PREDICATES, BATCH_43)

/** A week's easy runs: easy type, not the long run, not a shakeout. Their kilometres, self-paced; one that cannot be
 *  priced is left out rather than counted as no ground covered. */
const easyRunKms = (w: Week): number[] => daysOf(w).flatMap(({ session: s }) => {
  if (!s || s.type !== 'easy' || isLongRun(s) || isShakeout(s)) return []
  const km = sessionKmSelfPaced(s)
  return km == null ? [] : [km]
})

const BATCH_44: Partial<Record<RuleId, Predicate>> = {
  // §89 Am. 2 (ACHILLES-QUALITY-ONSET-01): for a tendon history, the first non-deload week carrying a quality session
  // (a) has a long run no longer than the last loading week's, and (b) easy runs whose mean is no smaller than that
  // week's, less one rounding step. Re-derived from the plan; the producer's held-week list is not read.
  'INV-PLAN-TENDON-ONSET-EASY-HELD': (plan, { profile }) => {
    if (!hasTendonOnsetHistory(profile.injuries?.value ?? [])) return []
    const ws = plan.weeks.filter(w => w.n >= 1 && w.type !== 'race')
    const i = ws.findIndex(w => !isDeloadWeek(w) && daysOf(w).some(({ session: s }) => !!s && isQualitySession(s)))
    if (i <= 0) return []
    let j = i - 1
    while (j >= 0 && isDeloadWeek(ws[j])) j--
    if (j < 0) return []
    const onset = ws[i], prev = ws[j]
    const longOf = (w: Week): Session | null =>
      daysOf(w).map(({ session: s }) => s).find((s): s is Session => !!s && isLongRun(s)) ?? null
    const mean = (x: number[]) => x.length ? x.reduce((a, b) => a + b, 0) / x.length : null
    const out: Raw[] = []
    // Like with like: two distance-anchored long runs by km, two duration-anchored by minutes (the producer holds a
    // minutes-built week by its minutes), a mixed pair by self-paced km. An unpriceable side is no finding.
    const [so, sp] = [longOf(onset), longOf(prev)]
    const grown = (() => {
      if (!so || !sp) return null
      if (so.distance_km != null && sp.distance_km != null) return so.distance_km > sp.distance_km + 0.01 ? `${so.distance_km} km against ${sp.distance_km} km` : ''
      if (so.distance_km == null && sp.distance_km == null && so.duration_mins != null && sp.duration_mins != null) {
        return so.duration_mins > sp.duration_mins ? `${so.duration_mins} min against ${sp.duration_mins} min` : ''
      }
      const [lo, lp] = [sessionKmSelfPaced(so), sessionKmSelfPaced(sp)]
      if (lo == null || lp == null) return null
      return lo > lp + 0.01 ? `${lo.toFixed(1)} km against ${lp.toFixed(1)} km` : ''
    })()
    // A peak-phase onset week's long run is §47's: its alternation decides which peak long runs step back.
    if (onset.phase !== 'peak' && grown) out.push({ rule_id: 'INV-PLAN-TENDON-ONSET-EASY-HELD', week: onset.n, day: null,
      detail: `the long run grows in the first quality week: ${grown} in week ${prev.n}` })
    const [eo, ep] = [mean(easyRunKms(onset)), mean(easyRunKms(prev))]
    // Warn, not error: the ruled mechanism cannot deliver this arm where the week is held flat by §2 and the quality
    // session is longer than the easy run it replaces (ACHILLES-ONSET-FLAT-WEEK-01, back to the board).
    if (eo != null && ep != null && eo < ep - GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM - 0.01) out.push({
      rule_id: 'INV-PLAN-TENDON-ONSET-EASY-HELD', week: onset.n, day: null, severity: 'warn',
      detail: `easy runs shrink in the first quality week: mean ${eo.toFixed(2)} km against ${ep.toFixed(2)} km in week ${prev.n}` })
    return out
  },
}
Object.assign(PREDICATES, BATCH_44)

/** §117's readiness bar: finish goal, structurally a beginner, a DECLARED longest run (0 counts) under
 *  the race's share. Absence prescribes nothing. */
function runWalkUnderBar({ input, profile }: VerifyContext): boolean {
  if (profile.race.goal !== 'finish' || profile.levels.structural.value !== 'beginner') return false
  const longest = input.longest_recent_run_km
  if (typeof longest !== 'number' || longest < 0) return false
  return longest < input.race_distance_km * (GENERATION_CONFIG.RUNWALK_PRESCRIBE_LONGEST_RUN_PCT_OF_RACE / 100)
}
/** Maintenance plans are their own population: compared in `verifierMaintenance.test.ts`. */
export const MAINTENANCE_RULES = Object.keys(BATCH_37) as RuleId[]

const SEVERITY = new Map(RULES.map(r => [r.id, r.kind === 'soft' ? 'warn' as const : 'error' as const]))
/** Rules the catalogue marks as conditionally severe: only these may set a finding's severity (code review, batch 20). */
const CONDITIONAL = new Set(RULES.filter(r => r.severity_note).map(r => r.id))

/** Every finding the ported predicates raise, with the severity the catalogue gives the rule. */
/**
 * WHICH CALLER IS ASKING. `lib/plan/validateStoredPlan.ts` runs one dispatch under three of these and
 * writes the difference out in each docstring: `validateSavedPlan` is `saved`, `validateStoredPlan` (the
 * daily audit and `/api/adjust-plan`) is `stored`, `validateRepairedPlan` is `repaired`.
 *
 * 🔴 IT IS A REQUIRED ARGUMENT AND THERE IS NO DEFAULT, DELIBERATELY. A default here would be a policy
 * nobody chose, which is this repo's `a default argument hides an unwired parameter` class, and the
 * strictness is the whole point of the field: `STORED-PLAN-VALIDATOR-INPUT-01` is eight scripts that
 * each hand-rolled this choice and all eight got it wrong. Every call site says which it is.
 */
export type VerifierPolicy = 'saved' | 'stored' | 'repaired'

/** Which rules judge this plan, by its kind, as production routes it (`validateStoredPlan`): a base-build plan gets only
 *  the base-build validators, a maintenance plan that recorded its base volume only the maintenance validator, and
 *  every other plan (an unstamped maintenance plan included) the race rules. Code review: without this the race rules
 *  ran on base-build and maintenance plans and raised thousands of errors production never raises.
 *
 *  ✅ AND SINCE `VERIFIER-RESHAPE-POLICY-01` IT ALSO ANSWERS THE SECOND HALF OF THAT QUESTION — the
 *  CALLER's strictness — because the two halves belong to one owner. The old checker learned this the
 *  expensive way: when the kind dispatch and the strictness lived apart, eight repair scripts took the
 *  dispatch and skipped the policy. The skipped set is read from the catalogue's `skipped_by`, the one
 *  list both checkers share; `lib/plan/invariants.ts`'s `RESHAPE_SKIP_INVARIANTS` is the same set.
 *  ⚠️ Only `stored` skips anything today. `saved` and `repaired` are strict and are named rather than
 *  collapsed into one value, because they are different callers and the next exemption may split them. */
export function rulesFor(plan: Plan, policy: VerifierPolicy): RuleId[] {
  const kind = plan.meta?.plan_kind === 'base_build' ? BASE_BUILD_RULES
    : maintOf(plan) ? MAINTENANCE_RULES
    : PORTED_RULES.filter(r => !new Set<RuleId>([...BASE_BUILD_RULES, ...MAINTENANCE_RULES]).has(r))
  if (policy !== 'stored') return kind
  const skip = rulesSkippedBy('stored')
  return kind.filter(r => !skip.has(r))
}

/**
 * The prefix an UNVERIFIED finding's `detail` carries, and **the contract between this module and every
 * consumer that counts them.**
 *
 * 🔴 IT WAS TWO INDEPENDENT LITERALS AND NOTHING BOUND THEM. This module wrote the prefix inline and
 * `lib/ops/verifierShadow.ts` (deleted by ADR-027 B8; the one consumer now is `lib/engine/gate.ts`) matched it
 * with its own `startsWith('unverified:')`. **Found writing the L5
 * contract, 2026-11-26** (`ENGINE-CONTRACT-V2-COVERAGE-01`), and it is the
 * *never-match-a-refusal-by-its-message* class: rewording this string would have made the nightly live run
 * report **0 unverified** for ever, which reads as *"every rule evaluated cleanly"* — the most reassuring
 * possible wrong answer, **on the metric the B3 cut-over rests on.** And the failure was invisible to
 * `verifierShadow.test.ts`, which tests the summariser against a hand-supplied count and never exercises
 * the producer→consumer path.
 *
 * ⚠️ A consumer must classify on THIS constant, never on a string of its own.
 */
export const UNVERIFIED_PREFIX = 'unverified: '

/** Did this finding come from a predicate that could not evaluate, rather than from a breach? */
export const isUnverified = (f: Pick<VerifierFinding, 'detail'>): boolean => f.detail.startsWith(UNVERIFIED_PREFIX)

export function verifyPlan(plan: Plan, ctx: VerifyContext, policy: VerifierPolicy, only?: readonly string[]): VerifierFinding[] {
  // Each predicate is isolated (code review): one that cannot evaluate returns an UNVERIFIED finding for
  // its own rule, rather than ending the run and losing every other rule's findings. Never a silent pass.
  // `only`: a construction step that reads a few rules' findings judges just those (`judgeRulesForConstruction`).
  const judged = new Set(rulesFor(plan, policy).filter(r => !only || only.includes(r)))
  return (Object.entries(PREDICATES) as [RuleId, Predicate][]).filter(([id]) => judged.has(id)).flatMap(([id, p]) => {
    try { return p(plan, ctx) } catch (e) {
      return [{ rule_id: id, week: PLAN, day: null, detail: `${UNVERIFIED_PREFIX}${e instanceof Error ? e.message : String(e)}` }]
    }
  }).map(f => {
    const severity = (CONDITIONAL.has(f.rule_id) ? f.severity : undefined) ?? SEVERITY.get(f.rule_id) ?? 'error'
    // §32 Am. 1 binds the PRODUCER, which can always move or drop the offer. A plan already stored cannot, so under
    // `stored` (the adjust path and the daily audit) that arm warns: a reshape is never refused over an optional
    // line, and a plan built before Am. 1 is not reported as broken (live-plan policy: new plans only).
    // §40b Am. 5's distance check likewise: a plan stored before it states the budget km, which the producer can fix and
    // an adjustment cannot, so a stored plan warns rather than having a runner's change refused (measured 2026-12-13:
    // 1 live plan, 1 session).
    return { ...f, severity: policy === 'stored' && STORED_WARN.has(f.rule_id) && severity === 'error' ? 'warn' as const : severity }
  })
}

export const PORTED_RULES = Object.keys(PREDICATES) as RuleId[]

/**
 * A post-race maintenance block judged before it is wrapped as a plan (ADR-027 B8: `generateMaintenanceBlock`'s own
 * check, which ran the old `validateMaintenanceBlock`). The three facts are the ones `createMaintenancePlan` stamps, so
 * the block is judged exactly as the stored plan will be: `rulesFor` sends a stamped maintenance plan to
 * `MAINTENANCE_RULES` alone, and none of those reads the context.
 */
export function verifyMaintenanceBlock(weeks: Week[], facts: { baseWeeklyKm: number; injured: boolean; daysAvailable: number | null }): VerifierFinding[] {
  // No base volume, no ceiling to judge against: reported as unevaluated, never thrown, so the caller's own
  // policy (throw in development and test, log in production) still decides (code review, B8).
  if (!(facts.baseWeeklyKm > 0)) return MAINTENANCE_RULES.map(rule_id => ({ rule_id, severity: 'error' as const, week: PLAN, day: null,
    detail: `${UNVERIFIED_PREFIX}no positive base weekly km (${facts.baseWeeklyKm})` }))
  const plan = { meta: { plan_kind: 'maintenance', source_base_weekly_km: facts.baseWeeklyKm, source_injured: facts.injured,
    source_run_days_per_week: facts.daysAvailable }, weeks } as unknown as Plan
  // No maintenance rule reads the context, and this makes that a fact rather than a hope (code review, B8): a rule that
  // starts reading it fails as unverified, which `generateMaintenanceBlock` throws on in development and test.
  const noContext = new Proxy({}, { get: (_, k) => { throw new Error(`a maintenance rule read ctx.${String(k)}, which a block has none of`) } })
  return verifyPlan(plan, noContext as VerifyContext, 'saved')
}
