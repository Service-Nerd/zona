// L3 — recalibration and re-pricing (ADR-027 B4x, `ADR027-B4X-RECAL-WEEKCOPY`).
//
// Moved out of `lib/plan/ruleEngine.ts` unchanged, except that `applyRecalibration` takes `now` as a
// REQUIRED argument: `lib/engine` reads no clock (ARCH-ENG-005). The wall-clock read stays in the
// `ruleEngine.ts` wrapper, where it was, so the recalibrate-zones route is unchanged.
import type { Plan, Session, BenchmarkInput } from '@/types/plan'
import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import { catalogueRowFor } from '@/lib/plan/catalogueLink'
import { isLongRun, isQualitySession } from '@/lib/plan/sessionRole'
import { type PaceAnchorMap } from '@/lib/plan/resolveMainSet'
import { buildPaceFromVDOT } from '@/lib/plan/paceBands'
import type { PaceGuide } from '@/lib/plan/paceBands'
import { racePaceMinPerKm } from '@/lib/plan/aerobicEstimate'
import { RACE_OPENING_PREFIX, goalPaceReach, benchmarkFreshness, hasGoalGapSentence, replaceGoalGapSentence } from '@/lib/plan/goalPaceReach'
import { fitnessAnchorMap } from '@/lib/plan/fitnessAnchorMap'
import { alignDerivedToStructure } from '@/lib/plan/derivedSetAnchors'
import { writeScoped } from '@/lib/plan/recalibrationScope'
import { transitionBand } from '@/lib/plan/progressionTransition'
import { rescalePaceBand, paceBandCentreSecs } from '@/lib/plan/rescalePaceBand'
import { raceOpeningNote } from '@/lib/engine/planner/raceSessionBuild'
import { paceStrToMins } from '@/lib/engine/planner/paceString'
import { currentRacePaceStr } from '@/lib/engine/planner/paceLevel'
import { applyVdotDiscount, calcVDOTFromBenchmark, buildFallbackPace } from '@/lib/plan/runnerPace'
import { applyHrToPlan } from '@/lib/plan/zones'
import { bandVdotFor } from '@/lib/plan/anchorBand'

// ─── Apply new benchmark to all sessions from a given week ───────────────────
// Used by the recalibrate-zones API to update future weeks after a re-test.

type PriorPricing = NonNullable<Plan['meta']['prior_pricing']>

/**
 * RECAL-CHECKER-PAST-WEEKS-01 — whether the plan's pricing history is complete. A plan re-priced before the record
 * existed carries no `prior_pricing` but a benchmark other than the one it was built from (a time trial, or Update
 * Paces), so its first entry would name that move's fitness, not the fitness its distances were sized at. Such a plan
 * gets no record and is judged as it always was.
 */
function pricingHistoryKnown(plan: Plan): boolean {
  if (plan.meta.prior_pricing) return true
  if ((plan.meta.recalibrations_applied ?? []).length > 0) return false
  const built = (plan.meta.generator_input as { benchmark?: unknown } | undefined)?.benchmark
  return JSON.stringify(plan.meta.benchmark ?? null) === JSON.stringify(built ?? null)
}

/**
 * The record after a trial re-prices from `fromWeekN`. `repriceWeeksFrom` moves only a step still carrying the latest
 * fitness's band, so a trial from a week EARLIER than the last one leaves the weeks an earlier entry covers exactly as
 * they were: the record only ever grows forward, and a stretch already covered is not re-described.
 */
function priorPricingAfter(plan: Plan, fromWeekN: number): PriorPricing {
  const prior = plan.meta.prior_pricing ?? []
  const last = prior[prior.length - 1]
  const until = Math.max(fromWeekN - 1, last ? last.until_week : -Infinity)
  if (last && until === last.until_week) return prior
  return [...prior, { until_week: until, vdot: plan.meta.vdot ?? null, vdot_training_anchor: plan.meta.vdot_training_anchor ?? null }]
}

/** Does this benchmark imply a usable VDOT? The one guard `applyRecalibration` returns early on, exported so
 *  `adapt`'s `benchmark_recorded` refuses on the same condition (BENCHMARK-STAMP-NO-REPRICE-01). */
export function benchmarkRepricable(benchmark: BenchmarkInput): boolean {
  const v = calcVDOTFromBenchmark(benchmark)
  return Number.isFinite(v) && v > 0
}

export function applyRecalibration(
  plan: Plan,
  benchmark: BenchmarkInput,
  fromWeekN: number,
  /** The instant §10's staleness ramp is measured at. Required: L3 reads no clock (ARCH-ENG-005). */
  now: Date,
): Plan {
  if (!benchmarkRepricable(benchmark)) return plan
  const rawVdot = calcVDOTFromBenchmark(benchmark)

  // Apply the same conservative discount as initial generation (CoachingPrinciples §10).
  const { vdot, discountPct } = applyVdotDiscount(rawVdot, benchmark, now)

  // ⚠️ PRICE FROM THE VALUES THAT GET STAMPED, NOT THE ONES COMPUTED. `meta`
  // stores both VDOTs rounded to 1dp, so pricing from the unrounded figures
  // leaves a plan whose own bands cannot be reproduced from its own metadata —
  // measured as a ONE SECOND drift, which is enough to make
  // `INV-PLAN-STEP-PACE-FROM-GUIDE` call a correctly re-priced CV step
  // off-guide. Rounding first costs nothing a runner can perceive and makes the
  // plan self-describing (§125).
  // RECAL-HR-BAND-01 — EXCEPT where a VDOT lands on the plan's own value at that precision: generation stamps the VDOT
  // unrounded, so that one keeps its exact value (each decided separately) rather than moving a rounding step, and the
  // plan is not re-priced for a fitness that did not move. So meta is rounded only where the VDOT actually moved.
  const r1 = (v: number) => Math.round(v * 10) / 10
  const keepRaw    = typeof plan.meta.vdot === 'number' && r1(plan.meta.vdot) === r1(rawVdot)
  const keepAnchor = typeof plan.meta.vdot_training_anchor === 'number' && r1(plan.meta.vdot_training_anchor) === r1(vdot)
  const storedRawVdot = keepRaw ? plan.meta.vdot as number : r1(rawVdot)
  const storedVdot    = keepAnchor ? plan.meta.vdot_training_anchor as number : r1(vdot)

  // 🔴 HR IS NOT WRITTEN BY A RECALIBRATION, AND IT USED TO BE — A SECOND LIVE
  // DEFECT, FOUND BY THE COMPOSITION GATE RATHER THAN BY THIS FIX.
  //
  // The old code set `hr_target = zones.qualityHR` on EVERY quality, tempo and
  // intervals session. Generation pairs a session's `zone` with the matching HR
  // band, so a VO2max row carries `zone: "Zone 4-5"` and `intervalsHR`; the flat
  // write replaced that with THRESHOLD HR and left the zone string alone.
  // Measured: **45 sessions across 36 plans state a zone their own HR target
  // contradicts**, at every recalibration magnitude INCLUDING a no-op, i.e. it
  // fired on runners whose fitness had not moved at all. §84's
  // `INV-PLAN-DISPLAY-ZONE-MATCHES-WORK` had caught this class once before, on
  // the generation side; nothing validated a recalibrated plan, so this copy
  // survived.
  //
  // That flat write is gone. Since ADR-026 the quality band IS a function of the
  // VDOT, so a benchmark does move it: RECAL-HR-BAND-01 (below the re-pricing)
  // re-derives the zone + HR PAIR per catalogue row through `applyHrToPlan` for
  // every quality session of an anchor-banded plan, each at the VDOT its own pace
  // was priced at (`hr_band_vdot`), so only re-priced sessions actually move.
  const pace  = buildPaceFromVDOT(storedVdot, storedRawVdot)

  const updated: Plan = JSON.parse(JSON.stringify(plan))
  // §125 — every write below goes through the declared scope, so an undeclared
  // one fails the build rather than reaching a plan.
  // RECAL-CHECKER-PAST-WEEKS-01 — the weeks before the trial keep the paces they were priced at, and every distance keeps
  // the fitness it was sized at (§125 Am. 3), so the plan records both rather than leave the checker to judge them at this one.
  // A trial that moves nothing still writes the record (unchanged, or empty), so the history stays known for the next one.
  if (pricingHistoryKnown(plan)) writeScoped(updated.meta, 'meta', 'prior_pricing', keepRaw && keepAnchor ? plan.meta.prior_pricing ?? [] : priorPricingAfter(plan, fromWeekN))
  writeScoped(updated.meta, 'meta', 'vdot', storedRawVdot)
  writeScoped(updated.meta, 'meta', 'vdot_training_anchor', storedVdot)
  writeScoped(updated.meta, 'meta', 'benchmark', benchmark)
  if (discountPct > 0 && !(keepRaw && keepAnchor)) writeScoped(updated.meta, 'meta', 'vdot_discount_applied_pct', discountPct)   // no move keeps its discount

  // §125 — EVERY QUANTITY THAT DESCENDS FROM PACE IS RE-DERIVED WITH IT.
  //
  // The old pace guide, rebuilt from the plan's own stamped VDOTs, is what makes
  // the re-pricing accountable rather than a guess: a step is re-priced only
  // when its stored band is the band its anchor meant at the OLD fitness. A step
  // that reads anything else was overridden by something this function does not
  // own — §22's goal substitution is the live example — and is left exactly
  // alone. Re-pricing it would silently re-aim a goal-paced rep at the runner's
  // new threshold, which is §22's override undone.
  // RECAL-HR-BAND-01 — a plan with no stamped VDOT was priced from the level table at `meta.fitness_level` (the
  // structural level `buildPlan` reads), so that table is its as-priced guide, exactly as `recal-live-repair.ts` uses.
  // Without it nothing on an unbenchmarked plan was re-priced: its first time trial moved only the easy pace.
  const level = plan.meta.fitness_level
  const oldPace = plan.meta.vdot != null && plan.meta.vdot_training_anchor != null
    ? buildPaceFromVDOT(plan.meta.vdot_training_anchor, plan.meta.vdot)
    : level === 'beginner' || level === 'intermediate' || level === 'experienced' ? buildFallbackPace(level) : null

  const repriced = repriceWeeksFrom(updated, oldPace, pace, fromWeekN)

  // §80 Amendment 2 (McMillan, binding) — a race opening that quotes CURRENT race fitness follows the time trial. Only
  // a session that already carries `race_opening_pace` is rewritten; this never switches a plan between the two openings.
  //
  // ⚠️ Priced from `storedVdot`, the value stamped on the plan, so the checker can reproduce it from the plan's own meta
  // (the one-second drift class this function's header records). ⚠️ NEVER FASTER THAN THE GOAL: a time trial that puts
  // current fitness past the goal leaves the opening as it was, because "open at X, then go after your goal" with X
  // quicker than the goal is incoherent.
  const goalMins = plan.meta.goal_pace_per_km ? paceStrToMins(plan.meta.goal_pace_per_km) : null
  for (const week of updated.weeks) {
    if (week.n < fromWeekN) continue
    for (const session of Object.values(week.sessions)) {
      if (!session || session.type !== 'race' || !session.race_opening_pace || session.distance_km == null) continue
      const freshMins = racePaceMinPerKm(storedVdot, session.distance_km)
      if (goalMins != null && freshMins <= goalMins) continue
      const fresh = currentRacePaceStr(storedVdot, session.distance_km)
      const notes = session.coach_notes ?? []
      const at = notes.findIndex(n => !!n && n.startsWith(RACE_OPENING_PREFIX))
      const opening = raceOpeningNote(session.distance_km, 'time_target', null, fresh)
      writeScoped(session, 'race_opening', 'race_opening_pace', fresh)
      writeScoped(session, 'race_opening', 'coach_notes', at >= 0 ? notes.map((n, k) => k === at ? opening : n) : [opening, ...notes.slice(0, 2)])
    }
  }

  // RECAL-MP-SEGMENT-01 — the long-run finishes are paces, so they are re-derived with every other pace (§125 clause 2),
  // accountable exactly as `repriceWeeksFrom`: only a finish reading a band the OLD guide produced moves, and every band
  // its notes quote moves with the guide (§24b's 5K/10K run quotes an MP middle beside its HM finish), in one pass so a
  // value just written is never matched again.
  //   • §24b's finish (5K/10K) is always the runner's band: re-derived whatever the goal decision.
  //   • §25's MP/HM finish (`mp_long_run` / `hm_pace_long_run`) is the runner's band only while §120 Am. 2's withholding
  //     holds. It moves only if the trial leaves the runner past the line (the generation rule, `decision.withheld`), and
  //     only if EVERY forward §25 finish reads the old guide: all of them move, the decision is RE-RECORDED at this VDOT
  //     (`goal_pace_reach`, with `from_week`: the checker treats the weeks before the trial as history; `kept_weeks` are
  //     kept), both gap figures follow and the gap sentence is re-stated by its owner. Otherwise none moves, so the
  //     record never describes a finish the plan does not carry (a plan priced before PLAN-VDOT-ROUNDTRIP-01 may not
  //     match).
  //
  // ⚠️ A TRIAL THAT PUTS THE RUNNER INSIDE THE LINE CHANGES NO §25 FINISH. Moving the finishes and the race opening to
  // goal pace was measured and breaches §22/§104 (a plan inside the line must carry goal-paced quality), and adding that
  // quality is a re-selection, which §125 Am. 2 forbids: the Coaching Board's question, RECAL-GOAL-REACH-02. An
  // ESTIMATED withholding (§120 Am. 4) carries no record; its §25 finishes are left alone rather than half-converted to a
  // measured decision (filed with RECAL-GOAL-REACH-DECLINE-01).
  const raceKm = updated.meta.race_distance_km
  const reach0 = updated.meta.goal_pace_reach
  const withheld0 = updated.meta.goal_pace_withheld
  const recordVdot = Math.round(storedVdot * 100) / 100   // the value the record stores, so producer and checker read one number
  const decision = goalPaceReach({ vdot: recordVdot, raceDistanceKm: raceKm, goalPaceMinPerKm: goalMins })
  const stillWithheld = !!(reach0 && withheld0 && withheld0.basis !== 'estimated' && decision?.withheld) && !(keepRaw && keepAnchor)
  const kept = new Set(reach0?.kept_weeks ?? [])
  if (oldPace) {
    const bands = ([[oldPace.marathonPaceStr, pace.marathonPaceStr], [oldPace.hmPaceStr, pace.hmPaceStr]] as const)
      .filter((p): p is readonly [string, string] => p[0] != null && p[1] != null)
    const movedBands = new Map(bands.filter(([o, n]) => o !== n))
    const anyOld = movedBands.size ? new RegExp(Array.from(movedBands.keys()).map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g') : null
    // `kept_weeks` belongs to the goal-pace decision, so it exempts only §25's finish; §24b's is re-derived there too.
    const forward = updated.weeks.filter(w => w.n >= fromWeekN)
      .flatMap(w => Object.values(w.sessions).filter((s): s is NonNullable<typeof s> => !!s?.lr_segment_pace && isLongRun(s))
        .map(s => ({ s, kept: kept.has(w.n) })))
    // The band each §25 finish was priced at: its own race's pace, never the other one (the checker judges it so).
    // Identified POSITIVELY through the catalogue owner (a legacy session missing its stamp still resolves by label):
    // §25's finish is its row, §24b's has none (as `lib/engine/planner/segmentPricing.ts` reads it), and any other long run is left alone.
    const rowOf = (s: typeof forward[number]['s']) => catalogueRowFor(s)?.id
    const raceBand = (id: string | undefined) => id === 'mp_long_run' ? oldPace.marathonPaceStr : id === 'hm_pace_long_run' ? oldPace.hmPaceStr : undefined
    const isRaceFinish = (s: typeof forward[number]['s']) => rowOf(s) === 'mp_long_run' || rowOf(s) === 'hm_pace_long_run'
    const raceFinishes = forward.filter(f => isRaceFinish(f.s) && !f.kept)
    // With no forward §25 finish (a 5K/10K plan, or a marathon past its last MP long run) the record and the gap sentence
    // still follow the trial: nothing on the plan describes the old fitness, and the race opening moved with it.
    const raceAccounted = stillWithheld && raceFinishes.every(f => f.s.lr_segment_pace === raceBand(rowOf(f.s)))
    for (const { s: session, kept: isKept } of forward) {
      if (isRaceFinish(session) ? (isKept || !raceAccounted) : rowOf(session) != null) continue   // goal-paced, kept, the board's, or not a §24b finish
      const to = movedBands.get(session.lr_segment_pace!)
      if (to) writeScoped(session, 'long_run_segment', 'lr_segment_pace', to)
      const notes = anyOld ? (session.coach_notes ?? []).map(n => n && n.replace(anyOld, m => movedBands.get(m) ?? m)) : session.coach_notes ?? []
      if (notes.some((n, k) => n !== session.coach_notes?.[k])) writeScoped(session, 'long_run_segment', 'coach_notes', notes)
    }
    if (raceAccounted) {
      const gap = Math.round(decision!.gapPct * 10) / 10
      writeScoped(updated.meta, 'meta', 'goal_pace_reach', {
        ...reach0!, gap_pct: gap, vdot: recordVdot, from_week: Math.max(reach0!.from_week ?? fromWeekN, fromWeekN),
      })
      writeScoped(updated.meta, 'meta', 'goal_pace_withheld', { ...withheld0!, gap_pct: gap })
      const note = updated.meta.difficulty_note
      // The lever follows the new benchmark's age when it has one (GOALPACE-GAP-LEVER-COPY-01); the route dates the in-plan
      // trial (RECAL-TRIAL-UNDATED-01). A benchmark that still arrives undated keeps the lever already on the note.
      const freshness = benchmark.benchmark_date ? benchmarkFreshness({ hasDate: true, discountPct }) : undefined
      if (note && hasGoalGapSentence(note)) writeScoped(updated.meta, 'meta', 'difficulty_note', replaceGoalGapSentence(note, decision!.gapPct, freshness))
    }
  }

  // RECAL-HR-BAND-01 — under ADR-026 the quality band is the pace anchor in HR (§84 Am. 2), so when the pace moves the
  // band moves with it. Changes no load, so §125 Am. 3's veto (distance) does not reach it.
  // On an anchor-banded plan, a quality session that carries an HR band and was NOT re-priced (an earlier week, an
  // overridden step) keeps the pace of the fitness it was priced at, so it records that VDOT: an HR correction then
  // bands it right. `null` when it was priced with no VDOT (an unbenchmarked plan built before §84 Am.
  // 3, on the zone table). A re-priced session, or one whose prior equals the new anchor, carries no stamp.
  const moved = plan.meta.vdot !== storedRawVdot || plan.meta.vdot_training_anchor !== storedVdot
  if (moved && oldPace && plan.meta.hr_band_source === 'anchor') {
    plan.weeks.forEach((w, i) => {
      for (const [day, was] of Object.entries(w.sessions)) {
        const s = updated.weeks[i].sessions[day as keyof typeof w.sessions]
        if (!was || !s || !isQualitySession(s)) continue
        // No HR band (an effort-governed row, or a runner with no max HR): nothing to describe, and no stale stamp kept.
        if (typeof s.hr_target !== 'string') { if (s.hr_band_vdot !== undefined) writeScoped(s, 'hr', 'hr_band_vdot', undefined); continue }
        const prior = repriced.has(s) ? storedVdot : bandVdotFor(plan.meta, was)   // an older stamp is its own prior
        // Exact equality only: a past band priced at an unrounded generation VDOT must not be re-judged at the rounded one.
        const stamp = prior === storedVdot ? undefined : prior
        if (stamp !== s.hr_band_vdot) writeScoped(s, 'hr', 'hr_band_vdot', stamp)
      }
    })
  }

  // Every quality session is re-banded at its own VDOT (`bandVdotFor`): a re-priced one at the new anchor, one left
  // behind at its stamp, which reproduces the band it already had. Only on an anchor-banded plan: a pre-ADR-026
  // zone-table band and an easy run's band are not the VDOT's. Copied through the declared scope only where it differs.
  const rhr = updated.meta.resting_hr, mhr = updated.meta.max_hr
  if (repriced.size && updated.meta.hr_band_source === 'anchor' && typeof rhr === 'number' && typeof mhr === 'number') {
    const banded = applyHrToPlan(updated as never, rhr, mhr) as unknown as Plan
    updated.weeks.forEach((w, i) => {
      for (const [day, s] of Object.entries(w.sessions)) {
        const b = banded.weeks[i].sessions[day as keyof typeof w.sessions]
        if (!s || !b || !isQualitySession(s)) continue
        if (b.zone !== s.zone) writeScoped(s, 'hr', 'zone', b.zone)
        if (b.hr_target !== s.hr_target) writeScoped(s, 'hr', 'hr_target', b.hr_target)
      }
    })
  }
  return updated
}

/**
 * THE SINGLE OWNER OF RE-PRICING A PLAN'S WEEKS (§125), mutating `plan` in place
 * from `fromWeekN` onwards.
 *
 * ⚠️ `oldPace` IS A PARAMETER AND THAT IS THE WHOLE POINT. `applyRecalibration`
 * derives it from the plan's own stamped VDOTs, which is right for a live
 * recalibration. A REPAIR cannot: `RECAL-PACE-TWO-WRITER-01`'s own writer moved
 * `meta.vdot` forward while leaving the steps behind, so on a damaged plan the
 * metadata no longer describes what the steps read, and the caller is the only
 * thing that knows. Exported so `scripts/recal-live-repair.ts` can say so
 * explicitly — including the case where the steps were never priced from a VDOT
 * at all, but from `buildFallbackPace`'s level table (a runner who generated a
 * plan with no benchmark). Two entry points, ONE implementation: the repair must
 * not be a second copy of this walk.
 */
export function repriceWeeksFrom(
  plan: Plan,
  oldPace: PaceGuide | null,
  pace: PaceGuide,
  fromWeekN: number,
): Set<Session> {
  const oldAnchors = oldPace ? fitnessAnchorMap(oldPace) : null
  const newAnchors = fitnessAnchorMap(pace)
  // RECAL-HR-BAND-01 — the structured sessions whose pace actually moved, so the HR band moves only where the pace did.
  const repriced = new Set<Session>()

  for (const week of plan.weeks) {
    if (week.n < fromWeekN) continue
    for (const session of Object.values(week.sessions)) {
      if (!session || session.type === 'strength' || session.type === 'rest') continue
      if (session.type === 'easy' || isLongRun(session) || session.type === 'recovery') {
        writeScoped(session, 'session', 'pace_target', pace.easyPaceStr)
        // ⚠️ `duration_mins` IS DELIBERATELY NOT RE-DERIVED HERE, AND IT IS A
        // DECLARED RESIDUAL, NOT AN OVERSIGHT. An easy run is distance-anchored
        // from the week's volume budget and its duration is `dur(km, easyPace)`,
        // so it IS pace-derived and §125 reads as covering it. But growing a
        // beginner's prescribed minutes is a load change on the cohort whose
        // sessions are 95.8% duration-anchored, and that cohort was not in the
        // submission the board measured (quality-session sizing). Extending a
        // ruling to a population it never saw is how this repo has shipped
        // defects before. Filed as RECAL-EASY-DURATION-01.
      } else if (isQualitySession(session)) {
        if (repriceStructuredSession(session, { oldAnchors, newAnchors, pace })) repriced.add(session)
      }
    }
  }
  return repriced
}

/**
 * §125 — re-price ONE structured session's steps, header and distance.
 *
 * ⚠️ RE-DERIVATION ONLY, NEVER RE-SELECTION (Coaching Board
 * RECAL-SIZING-PROPERTY-01 amendment 2). No variant changes, no session is
 * substituted, and the WORK-MINUTE DOSE is untouched — Willy's binding
 * amendment, and the reason `duration_mins` is never written here. Distance
 * follows the dose; the dose never follows the distance.
 *
 * ⚠️ THE FALLBACK IS THE CATEGORY BAND AND THAT IS NOT A SHRUG. Where the
 * session's anchors cannot be recovered, the header is the runner's threshold
 * band at the NEW fitness — re-priced, never stale — which is exactly what
 * generation itself emits for a row it cannot dose. The alternative, leaving the
 * old band in place, is the defect this whole item exists to fix.
 */
function repriceStructuredSession(
  session: Session,
  ctx: {
    oldAnchors: PaceAnchorMap | null
    newAnchors: PaceAnchorMap
    pace: PaceGuide
  },
): boolean {
  const { oldAnchors, newAnchors, pace } = ctx
  const aligned = oldAnchors ? alignDerivedToStructure(session) : null
  if (!aligned) return false

  // The factor the runner's fitness moved by, taken from the FIRST work step
  // whose anchor is accountable. One factor per session, so the header, the
  // ramp and the distance all move together rather than being recomputed
  // independently and disagreeing.
  let factor: number | null = null
  let changed = false   // RECAL-HR-BAND-01: a WORK step (or the ramp) now reads a different pace: the session is at the new fitness

  for (const { derived, structural, } of aligned) {
    if (structural.target.kind !== 'pace') continue        // effort / zone — §24b
    const anchor = structural.target.anchor
    const was = oldAnchors![anchor]
    const now = newAnchors[anchor]
    // Both halves required: an anchor with no band at the new fitness (§24b — a
    // beginner is prescribed no M/HM segment) and a step that does not read what
    // its anchor used to mean are both left alone, on purpose. The second is how
    // §22's goal substitution survives: a goal-paced step reads the goal band,
    // not the old T band, so it never matches and is never re-aimed.
    if (was == null || now == null || derived.pace !== was) continue
    if (factor == null && structural.role === 'work') {
      const a = paceBandCentreSecs(was), b = paceBandCentreSecs(now)
      if (a != null && b != null && a > 0) factor = b / a
    }
    if (now !== derived.pace && structural.role === 'work') changed = true   // the band describes the work
    writeScoped(derived, 'derived_step', 'pace', now)
  }

  // ⚠️ THE PROGRESSION RAMP IS A WORK STEP AND THE LOOP ABOVE CANNOT SEE IT.
  // `resolveTransition` prices a ramp from TWO anchors and renders it as
  // "5:58 → 5:12 /km", so its stored pace matches no single anchor band and it
  // was silently left stale — found by `INV-PLAN-STEP-PACE-FROM-GUIDE` firing on
  // this function's own output, which is the only reason it is handled at all.
  const { from, to } = GENERATION_CONFIG.PROGRESSION_TRANSITION_ANCHORS
  const wasRamp = transitionBand(oldAnchors![from], oldAnchors![to])
  const nowRamp = transitionBand(newAnchors[from], newAnchors[to])
  if (wasRamp && nowRamp) {
    for (const { derived } of aligned) {
      if (derived.pace === wasRamp) { if (nowRamp !== wasRamp) changed = true; writeScoped(derived, 'derived_step', 'pace', nowRamp) }
    }
  }

  // Nothing was accountably re-priced, so nothing downstream may move either.
  // ⚠️ `factor === 1` IS THE NO-OP CASE AND IT MUST RETURN HERE. Recalibrating
  // to the benchmark the runner already had changed 7 plans' delivered volume,
  // because re-deriving the distance round-trips through the rounded duration
  // and lands a rounding step away from the stored value. A recalibration that
  // changes nothing must change nothing.
  // RECAL-HR-BAND-01: a session whose work moved IS re-priced, even when the header factor is 1 or unknown.
  if (factor == null || factor === 1) return changed

  // ⚠️ THE HEADER IS SCALED, NOT RECOMPUTED, AND THAT IS THE WHOLE LESSON OF
  // THIS FUNCTION'S FIRST VERSION. Recomputing it through `qualityHeaderPace`
  // without a rep plan is a legitimate branch and the wrong one here: it emits a
  // different FORM from the one generation wrote, so recalibrating a runner to
  // the benchmark they already had introduced 72 new violations across 36 plans.
  // Scaling preserves width and shape and is a no-op at factor 1.
  if (session.pace_target != null) {
    writeScoped(session, 'structured', 'pace_target',
      rescalePaceBand(session.pace_target, factor))
  }

  // 🔴 CLAUSE 3 — RE-DERIVING THE DISTANCE — IS DEFERRED, AND THE DEFERRAL IS
  // MEASURED RATHER THAN CAUTIOUS. §125 clause 3 says everything descending
  // from pace is re-derived, distance included, and the board ruled that having
  // measured the session-level error (mean 7%, worst 11.9%) and the weekly
  // effect (0.5–0.8%). It did NOT have these numbers, which the composition gate
  // produced afterwards — new invariant violations introduced per 36 plans:
  //
  //   clause 3 OFF : same benchmark 0 (byte-identical) · ±4–8% 0 · ±12.5% 9 · +20.8% 24
  //   clause 3 ON  : same benchmark 0 (byte-identical) · ±4–8% 10–13 · ±12.5% 21 · +20.8% 59
  //
  // Re-deriving the distance moves the week's delivered volume, so §2's
  // `INV-PLAN-DELIVERED-RAMP` and the minimum session size start breaching at
  // magnitudes where nothing breaches today — INCLUDING the ±4–8% band that is
  // the common case. **A fix that introduces a load-rule breach at the common
  // magnitude is not a fix**, and whether the remedy is to let the week absorb
  // it (ADR-022's mirror) or to re-size the plan is a Coaching Board question,
  // not a judgement to make inside a defect fix.
  //
  // So the distance is left as generation priced it, which is the status quo and
  // the declared residual §125 already carries. Filed as RECAL-DISTANCE-CLAUSE3-01
  // with these figures. The remaining 9/24 at large magnitudes are §8's
  // coherence check on DISTANCE-ANCHORED REP ROWS, where clauses 1 and 2
  // genuinely contradict each other — 6 × 1600 m run slower takes longer, so a
  // fixed dose and a re-derived pace cannot both hold. Leaving those rows stale
  // was measured too and is WORSE (it trips §125's own step-provenance check at
  // every magnitude, 24–51 per 36 plans), so they are re-priced and the breach
  // is declared. Filed as RECAL-DISTANCE-REPS-01.
  // The implementation is deliberately NOT left behind an `if (false)`. Dead code
  // behind a flag is how a deferral stops being read; the one line it needs is
  //   distance_km = roundDistance(segmentPricedDistance(
  //     mainSetMinutes(duration_mins), bandCentre(pace_target), pace.minPerKmEasy))
  // and `scripts/recalibration-sizing-residual.ts` regenerates the numbers above
  // on demand.
  return true
}
