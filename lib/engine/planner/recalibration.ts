// L3 — recalibration and re-pricing (ADR-027 B4x, `ADR027-B4X-RECAL-WEEKCOPY`).
//
// Moved out of `lib/plan/ruleEngine.ts` unchanged, except that `applyRecalibration` takes `now` as a
// REQUIRED argument: `lib/engine` reads no clock (ARCH-ENG-005). The wall-clock read stays in the
// `ruleEngine.ts` wrapper, where it was, so the recalibrate-zones route is unchanged.
import type { Plan, Session, BenchmarkInput } from '@/types/plan'
import { GENERATION_CONFIG, raceDistanceKey } from '@/lib/plan/generationConfig'
import { catalogueRowFor } from '@/lib/plan/catalogueLink'
import { isLongRun, isQualitySession } from '@/lib/plan/sessionRole'
import { type PaceAnchorMap } from '@/lib/plan/resolveMainSet'
import { buildPaceFromVDOT } from '@/lib/plan/paceBands'
import type { PaceGuide } from '@/lib/plan/paceBands'
import { racePaceMinPerKm } from '@/lib/plan/aerobicEstimate'
import { RACE_OPENING_PREFIX, quotesGoalPace, goalPaceReach, benchmarkFreshness, hasGoalGapSentence, replaceGoalGapSentence, goalGapSentence } from '@/lib/plan/goalPaceReach'
import { fitnessAnchorMap } from '@/lib/plan/fitnessAnchorMap'
import { alignDerivedToStructure } from '@/lib/plan/derivedSetAnchors'
import { writeScoped } from '@/lib/plan/recalibrationScope'
import { transitionBand } from '@/lib/plan/progressionTransition'
import { rescalePaceBand, paceBandCentreSecs } from '@/lib/plan/rescalePaceBand'
import { raceOpeningNote } from '@/lib/engine/planner/raceSessionBuild'
import { paceStrToMins } from '@/lib/engine/planner/paceString'
import { currentRacePaceStr } from '@/lib/engine/planner/paceLevel'
import { applyVdotDiscount, calcVDOTFromBenchmark, storedFallbackPace } from '@/lib/plan/runnerPace'
import { applyHrToPlan, computeZones } from '@/lib/plan/zones'
import { bandVdotFor } from '@/lib/plan/anchorBand'
import { CURRENT_PACE_LR_VOICE } from '@/lib/engine/planner/longRunPlace'
import { racePacedZone } from '@/lib/engine/planner/qualitySession'
import { raceDistanceDisplayName } from '@/lib/format'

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
    : level === 'beginner' || level === 'intermediate' || level === 'experienced' ? storedFallbackPace(level, plan.meta) : null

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
  let raceAccounted = false
  const prevAnchor = reach0 ? recordedFitness(plan, reach0.vdot)?.anchor ?? reach0.vdot : null
  // The string the earlier decline actually wrote: rebuilt from a rounded VDOT it can be a second off, and a note quoting
  // it would then never match (code review).
  const prevRacePace = prevAnchor != null && raceKm ? carriedPace(plan, currentRacePaceStr(prevAnchor, raceKm)) : null
  // On a plan a trial already declined, the race-pace work must also be re-priceable from the record's race pace before
  // the record moves (all or nothing, as the first decline; code review).
  const laterWorkOk = reach0?.declined_from_week == null || (prevRacePace != null
    && canDecline(plan, updated, { fromWeekN, kept, pace, goalStr: prevRacePace, finishes: false }))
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
    // §25's finish is priced at the fitness the decision RECORD names, which is not the plan's latest anchor once a trial
    // that left the runner inside the line has moved that anchor and re-priced none of the finishes (ruling 4; code
    // review). So the finishes are matched, and moved, from the record's guide; §24b's follow every trial, from `oldPace`.
    const recordFit = reach0 ? recordedFitness(plan, reach0.vdot) : null
    const finishPace = recordFit ? buildPaceFromVDOT(recordFit.anchor, recordFit.vdot) : oldPace
    const raceMoved = new Map(([[finishPace.marathonPaceStr, pace.marathonPaceStr], [finishPace.hmPaceStr, pace.hmPaceStr]] as const)
      .filter((p): p is readonly [string, string] => p[0] != null && p[1] != null && p[0] !== p[1]))
    const raceOld = raceMoved.size ? new RegExp(Array.from(raceMoved.keys()).map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g') : null
    const raceBand = (id: string | undefined) => id === 'mp_long_run' ? finishPace.marathonPaceStr : id === 'hm_pace_long_run' ? finishPace.hmPaceStr : undefined
    const isRaceFinish = (s: typeof forward[number]['s']) => rowOf(s) === 'mp_long_run' || rowOf(s) === 'hm_pace_long_run'
    const raceFinishes = forward.filter(f => isRaceFinish(f.s) && !f.kept)
    // With no forward §25 finish (a 5K/10K plan, or a marathon past its last MP long run) the record and the gap sentence
    // still follow the trial: nothing on the plan describes the old fitness, and the race opening moved with it.
    raceAccounted = stillWithheld && laterWorkOk && raceFinishes.every(f => f.s.lr_segment_pace === raceBand(rowOf(f.s)))
    for (const { s: session, kept: isKept } of forward) {
      if (isRaceFinish(session) ? (isKept || !raceAccounted) : rowOf(session) != null) continue   // goal-paced, kept, the board's, or not a §24b finish
      const [moves, old] = isRaceFinish(session) ? [raceMoved, raceOld] : [movedBands, anyOld]
      const to = moves.get(session.lr_segment_pace!)
      if (to) writeScoped(session, 'long_run_segment', 'lr_segment_pace', to)
      const notes = old ? (session.coach_notes ?? []).map(n => n && n.replace(old, m => moves.get(m) ?? m)) : session.coach_notes ?? []
      if (notes.some((n, k) => n !== session.coach_notes?.[k])) writeScoped(session, 'long_run_segment', 'coach_notes', notes)
    }
    if (raceAccounted) {
      const gap = Math.round(decision!.gapPct * 10) / 10
      writeScoped(updated.meta, 'meta', 'goal_pace_reach', {
        ...reach0!, gap_pct: gap, vdot: recordVdot, from_week: Math.max(reach0!.from_week ?? fromWeekN, fromWeekN),
        // Every fitness a decline priced work at: the weeks between `declined_from_week` and `from_week` carry one of
        // them, and a plan with no `prior_pricing` (history unknown) has no other record of which (code review).
        ...(reach0!.declined_from_week != null ? { declined_vdots: [...(reach0!.declined_vdots ?? [reach0!.vdot]), recordVdot] } : {}),
      })
      writeScoped(updated.meta, 'meta', 'goal_pace_withheld', { ...withheld0!, gap_pct: gap })
      const note = updated.meta.difficulty_note
      // The lever follows the new benchmark's age when it has one (GOALPACE-GAP-LEVER-COPY-01); the route dates the in-plan
      // trial (RECAL-TRIAL-UNDATED-01). A benchmark that still arrives undated keeps the lever already on the note.
      const freshness = benchmark.benchmark_date ? benchmarkFreshness({ hasDate: true, discountPct }) : undefined
      if (note && hasGoalGapSentence(note)) writeScoped(updated.meta, 'meta', 'difficulty_note', replaceGoalGapSentence(note, decision!.gapPct, freshness))
    }
  }

  // RECAL-GOAL-REACH-DECLINE-01 (Coaching Board 2026-12-19, ruling 3; §120 Am. 2's trial clause) — a confirmed trial that
  // puts a goal-paced runner past the line (the generation rule, no band) declines IN PLACE: every forward pace priced at
  // the goal is re-priced at the runner's own band, race day opens at their own race pace (§80 Am. 2), the decision is
  // recorded from the trial week and the gap is named. No session is swapped and no minutes or distance change (§125
  // Am. 2/3/5). The board vetoed the alternative, swapping in the withheld plan's sessions, because it lengthens them.
  // All or nothing, as the path above (code review): if any forward goal-priced item cannot be re-priced, nothing is, so
  // the record never says goal pace is withheld from a plan that still carries it.
  const declines = !!(reach0 && !withheld0 && decision?.withheld && plan.meta.goal_pace_per_km && goalMins != null && raceKm)
    && !(keepRaw && keepAnchor) && canDecline(plan, updated, { fromWeekN, kept, pace, goalStr: plan.meta.goal_pace_per_km!, finishes: true })
  if (declines) declineInPlace(updated, plan, {
    fromWeekN, kept, pace, repriced, pricedAt: plan.meta.goal_pace_per_km!, first: true,
    goalStr: plan.meta.goal_pace_per_km!, ownRacePace: currentRacePaceStr(storedVdot, raceKm), raceKm,
  })
  // A LATER trial on a plan a trial already declined (code review): its race-pace work reads the previous trial's race
  // pace, which no anchor band matches, so the ordinary re-pricing cannot see it. It follows this trial exactly when the
  // §25 finishes and the record do (`raceAccounted`), so the record never describes work the plan does not carry.
  // The work carries the race pace of the fitness the RECORD names, not the plan's latest anchor: a trial in between that
  // left the runner inside the line moved the anchor and re-priced none of it (ruling 4; code review).
  // With no pricing history to find it in (`prior_pricing` unwritten), the record's own VDOT is the anchor, as the checker
  // reads it: it is the same fitness to 0.01, inside the one-second match the re-pricing uses.
  if (raceAccounted && reach0?.declined_from_week != null && prevRacePace != null && raceKm) declineInPlace(updated, plan, {
    fromWeekN, kept, pace, repriced, pricedAt: prevRacePace, first: false,
    goalStr: plan.meta.goal_pace_per_km!, ownRacePace: currentRacePaceStr(storedVdot, raceKm), raceKm,
  })
  if (declines) {
    const gap = Math.round(decision!.gapPct * 10) / 10
    writeScoped(updated.meta, 'meta', 'goal_pace_reach', { ...reach0!, gap_pct: gap, vdot: recordVdot, from_week: fromWeekN, declined_from_week: fromWeekN, declined_vdots: [recordVdot] })
    writeScoped(updated.meta, 'meta', 'goal_pace_withheld', { gap_pct: gap, basis: 'measured' })
    if (updated.meta.difficulty_band !== 'very_demanding') writeScoped(updated.meta, 'meta', 'difficulty_band', 'demanding')
    // The lever follows the trial's age, as generation's does; an undated trial reads as stale (the route dates in-plan trials).
    const freshness = benchmark.benchmark_date ? benchmarkFreshness({ hasDate: true, discountPct }) : 'stale_or_unknown'
    // As generation writes a withheld plan's note: only the two arms louder than the withholding (a very short lead-in,
    // inputs that cap the build) keep their sentence, with the gap after it. Every other arm's sentence describes the
    // goal-paced plan this no longer is ("race-pace sessions will bite harder"), so the gap sentence replaces it.
    const louder = updated.meta.difficulty_band === 'very_demanding' || updated.meta.compression_classification === 'constrained_by_inputs'
    const note = louder ? updated.meta.difficulty_note : undefined
    writeScoped(updated.meta, 'meta', 'difficulty_note', note && hasGoalGapSentence(note)
      ? replaceGoalGapSentence(note, decision!.gapPct, freshness)
      : `${note ? `${note} ` : ''}${goalGapSentence(decision!.gapPct, freshness)}`)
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

/**
 * RECAL-GOAL-REACH-DECLINE-01 — re-price, in place, every forward pace the plan priced at the runner's GOAL, at the pace
 * they can run today. Mutates `plan`; reads `before`, the plan as it was before this trial, to decide what was goal-priced,
 * because the trial's own re-pricing can land an ordinary threshold band on the goal and it must not be mistaken for one. A step is recognised by the pace it carries (the goal string, or a band centred on
 * it, which is how §22 prices a threshold row on a goal-pace week), never by its label, so a session the runner did not
 * get at goal pace is never touched. Re-priced quality sessions join `repriced`, so their HR band follows (RECAL-HR-BAND-01).
 */
function declineInPlace(plan: Plan, before: Plan, ctx: {
  fromWeekN: number; kept: Set<number>; pace: PaceGuide; repriced: Set<Session>
  /** The pace the work is priced at now: the goal on the first decline, the previous trial's race pace on a later one. */
  pricedAt: string
  /** The first decline also moves §25's finish, writes the race opening and renames a goal-pace label; a later trial's
   *  re-pricing leaves those to the paths that already own them (the finish and opening follow every trial). */
  first: boolean
  goalStr: string; ownRacePace: string; raceKm: number
}): void {
  const { fromWeekN, kept, pace, repriced, first, goalStr, ownRacePace, raceKm } = ctx
  const fromStr = ctx.pricedAt
  const mhr = plan.meta.max_hr, rhr = plan.meta.resting_hr
  const zones = typeof mhr === 'number' && mhr > 0 ? computeZones(mhr, typeof rhr === 'number' ? rhr : undefined) : null
  const goalSecs = paceBandCentreSecs(fromStr), ownSecs = paceBandCentreSecs(ownRacePace)
  if (goalSecs == null || ownSecs == null || goalSecs <= 0 || fromStr === ownRacePace) return
  const atGoal = (p: string | null | undefined) => !!p && Math.abs((paceBandCentreSecs(p) ?? -99) - goalSecs) <= 1
  // Every pace figure in the text centred on the priced pace moves: the exact string to `to`, a band around it keeps its
  // width around the new centre (a note quoting the session's band, code review).
  // Bands first, then the bare figure only where it does not close a band: "4:20–4:30 /km" ends in the goal "4:30 /km"
  // and must not become "4:20–4:52 /km" (code review).
  const bare = new RegExp(`(?<![–-]\\s*)${fromStr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'g')
  const swap = (text: string, to: string) => text.replace(/\d+:\d{2}\s*[–-]\s*\d+:\d{2}/g,
    band => atGoal(band) ? rescalePaceBand(band, (paceBandCentreSecs(to) ?? goalSecs) / goalSecs) : band).replace(bare, to)
  // "Goal-pace sharpener" → "5K-pace sharpener", "Crisp at goal pace." → "Crisp at 5K pace.": the race the pace belongs to,
  // which is what generation names a substituted session. Capitalised only where the original word was.
  const race = raceDistanceDisplayName(raceDistanceKey(raceKm))
  const namePace = (text: string) => text.replace(/\b([Gg])oal([ -])([Pp])ace\b/g, (_m, g: string, sep: string, p: string) =>
    `${g === 'G' || race !== 'Marathon' ? race : 'marathon'}${sep}${p}ace`)
  // Every note is renamed first ("Crisp at goal pace." → "Crisp at 5K pace."). One that still names the goal after its
  // figures are swapped and renamed (the goal's figure in a form we do not parse, or "target pace") is dropped, not
  // rewritten: it would describe work the session no longer asks for. "Race pace" is the runner's own now and stays,
  // except on race day, where the checker's own detector (`quotesGoalPace`) is the rule.
  const writeNotes = (s: Session, kind: 'long_run_segment' | 'race_opening' | 'race_pace_session', notes: (string | null | undefined)[]) => {
    const kept = notes.map(n => n && namePace(n))
      .filter(n => !n || !quotesGoalPace(kind === 'race_opening' ? n : n.replace(/\brace[ -]pace\b/gi, ''), goalStr))
    if (kept.length !== (s.coach_notes ?? []).length || kept.some((n, k) => n !== s.coach_notes?.[k])) writeScoped(s, kind, 'coach_notes', kept)
  }
  plan.weeks.forEach((week, wi) => {
    if (week.n < fromWeekN || kept.has(week.n)) return
    for (const [day, session] of Object.entries(week.sessions)) {
      const was = before.weeks[wi]?.sessions[day as keyof typeof week.sessions]
      if (!session || !was) continue
      const row = catalogueRowFor(session)
      // §25's finish: the band generation uses past the line (GOAL-PACE-LR-CURRENT-01), with that rule's voice.
      if (first && isLongRun(session) && was.lr_segment_pace === goalStr && session.lr_segment_pace === goalStr && (row?.id === 'mp_long_run' || row?.id === 'hm_pace_long_run')) {
        const isMar = row.id === 'mp_long_run'
        const band = isMar ? pace.marathonPaceStr : pace.hmPaceStr
        if (!band) continue
        writeScoped(session, 'long_run_segment', 'lr_segment_pace', band)
        const voice = row.coach_voice_notes
        writeNotes(session, 'long_run_segment', (session.coach_notes ?? []).map(n =>
          n && voice && n === voice ? CURRENT_PACE_LR_VOICE[isMar ? 'MARATHON' : 'HM'] : n && swap(n, band)))
        continue
      }
      // Race day: an opening at the runner's own race pace, the opening generation writes past the line (§80 Am. 2).
      if (first && session.type === 'race' && typeof session.distance_km === 'number' && Math.abs(session.distance_km - raceKm) < 0.5 && !session.race_opening_pace) {
        const notes = session.coach_notes ?? []
        const at = notes.findIndex(n => !!n && n.startsWith(RACE_OPENING_PREFIX))
        const opening = raceOpeningNote(raceKm, 'time_target', null, ownRacePace)
        writeScoped(session, 'race_opening', 'race_opening_pace', ownRacePace)
        writeNotes(session, 'race_opening', at >= 0 ? notes.map((n, k) => k === at ? opening : n) : [opening, ...notes.slice(0, 2)])
        continue
      }
      // Only race-paced work: every goal-priced session is stamped `race_pace` at construction (§22), and a later trial's
      // re-pricing must not catch a threshold or HM band that happens to sit near the previous race pace.
      if (!isQualitySession(session) || session.stimulus !== 'race_pace') continue
      // Every goal-priced step goes to the runner's own race pace (ruling 3), in the form generation wrote it: the goal
      // string becomes the own-pace string, and a band centred on the goal (§22's substituted threshold or HM-pace row)
      // keeps its width around the new centre. The session stays what it was, race-pace work; only its pace moves.
      let factor: number | null = null
      ;(session.derived_set?.blocks ?? []).forEach((block, bi) => (block.steps ?? []).forEach((step, si) => {
        const wasPace = was.derived_set?.blocks[bi]?.steps?.[si]?.pace
        if (!atGoal(wasPace) || step.pace !== wasPace) return
        writeScoped(step, 'derived_step', 'pace', step.pace === fromStr ? ownRacePace : rescalePaceBand(step.pace!, ownSecs / goalSecs))
        // The step's own note follows the same path as the session's: figures swapped, renamed, and dropped if it still
        // names the goal (code review).
        if (step.note) {
          const note = namePace(swap(step.note, ownRacePace))
          const next = quotesGoalPace(note.replace(/\brace[ -]pace\b/gi, ''), goalStr) ? undefined : note
          if (next !== step.note) writeScoped(step, 'race_pace_session', 'note', next)
        }
        factor = ownSecs / goalSecs
      }))
      // A session priced at the goal in its header only (no derived set: a plan from before ADR-019) moves too.
      if (factor == null && atGoal(was.pace_target) && session.pace_target === was.pace_target) factor = ownSecs / goalSecs
      if (factor == null) continue
      repriced.add(session)
      // The header moves only if it was itself at the goal and nothing re-priced it since (code review): a header the
      // ordinary re-pricing already moved to a new anchor band is that band, not the goal.
      if (session.pace_target && atGoal(was.pace_target) && session.pace_target === was.pace_target) {
        writeScoped(session, 'structured', 'pace_target', rescalePaceBand(session.pace_target, factor))
      }
      // §83 Am.: the zone and HR follow the new pace, by the generation rule's owner. A runner with no HR data has none.
      if (zones && session.stimulus === 'race_pace' && session.zone) {
        const z = racePacedZone(ownSecs / 60, pace, zones)
        if (z.zone !== session.zone) writeScoped(session, 'hr', 'zone', z.zone)
        if (z.hr !== session.hr_target) writeScoped(session, 'hr', 'hr_target', z.hr)
      }
      writeNotes(session, 'race_pace_session', (session.coach_notes ?? []).map(n => n && swap(n, ownRacePace)))
      // Only on a session that carries its catalogue id: a legacy session finds its row BY LABEL (ADR-018's fallback), so
      // renaming it would cut the join (code review).
      if (session.catalogue_id && session.label && /\bgoal[ -]pace\b/i.test(session.label)) writeScoped(session, 'race_pace_session', 'label', namePace(session.label))
    }
  })
}

/**
 * Can every forward item priced at `goalStr` be re-priced? The same tests `declineInPlace` applies, read the same way:
 * from the pre-trial plan `before`, and only where `updated` (after the ordinary re-pricing) still carries it. Each §25
 * finish (MP/HM row) must read `goalStr` in both and the guide must carry its band (`finishes` only: a later trial's
 * finishes are the path above's). Each race-pace quality session must carry a step at `goalStr` that nothing has moved
 * since, or, with no derived set, a header that does.
 */
function canDecline(before: Plan, updated: Plan, ctx: { fromWeekN: number; kept: Set<number>; pace: PaceGuide; goalStr: string; finishes: boolean }): boolean {
  const { fromWeekN, kept, pace, goalStr, finishes } = ctx
  const goalSecs = paceBandCentreSecs(goalStr)
  if (goalSecs == null) return false
  const atGoal = (p: string | null | undefined) => !!p && Math.abs((paceBandCentreSecs(p) ?? -99) - goalSecs) <= 1
  return before.weeks.every((w, wi) => w.n < fromWeekN || kept.has(w.n) || Object.entries(w.sessions).every(([day, was]) => {
    const now = updated.weeks[wi]?.sessions[day as keyof typeof w.sessions]
    if (!was || !now) return true
    const row = catalogueRowFor(was)?.id
    if (isLongRun(was) && (row === 'mp_long_run' || row === 'hm_pace_long_run') && was.lr_segment_pace) {
      return !finishes || (was.lr_segment_pace === goalStr && now.lr_segment_pace === goalStr && !!(row === 'mp_long_run' ? pace.marathonPaceStr : pace.hmPaceStr))
    }
    // Race day opens at the goal only through `race_opening_pace`; the decline writes it where it is unset, so a race
    // that already opens AT the goal cannot be re-opened (code review).
    if (finishes && was.type === 'race') return !atGoal(was.race_opening_pace)
    if (!isQualitySession(was) || was.stimulus !== 'race_pace') return true
    const steps = (was.derived_set?.blocks ?? []).flatMap((b, bi) => (b.steps ?? []).map((st, si) => ({ st, now: now.derived_set?.blocks[bi]?.steps?.[si] })))
    return steps.length
      ? steps.some(x => atGoal(x.st.pace) && x.now?.pace === x.st.pace)
      : atGoal(was.pace_target) && now.pace_target === was.pace_target
  }))
}

/** The single-figure race pace a declined plan's race-pace work carries, if one is within a second of `computed`; else `computed`. */
function carriedPace(plan: Plan, computed: string): string {
  const c = paceBandCentreSecs(computed)
  for (const w of plan.weeks) for (const s of Object.values(w.sessions)) {
    if (!s || !isQualitySession(s) || s.stimulus !== 'race_pace') continue
    for (const st of (s.derived_set?.blocks ?? []).flatMap(b => b.steps ?? [])) {
      const m = st.pace ? paceBandCentreSecs(st.pace) : null
      if (st.role === 'work' && st.pace && !/[–-]/.test(st.pace) && c != null && m != null && Math.abs(m - c) <= 1) return st.pace
    }
  }
  return computed
}

/** The recorded fitness (raw and anchor VDOT) whose anchor the decision record names (`goal_pace_reach.vdot`, to 0.01). */
function recordedFitness(plan: Plan, recordVdot: number): { vdot: number; anchor: number } | null {
  const known = [{ vdot: plan.meta.vdot, anchor: plan.meta.vdot_training_anchor },
    ...(plan.meta.prior_pricing ?? []).map(p => ({ vdot: p.vdot, anchor: p.vdot_training_anchor }))]
  const hit = known.find(k => typeof k.anchor === 'number' && typeof k.vdot === 'number' && Math.abs(Math.round(k.anchor * 100) / 100 - recordVdot) < 0.006)
  return hit ? { vdot: hit.vdot as number, anchor: hit.anchor as number } : null
}
