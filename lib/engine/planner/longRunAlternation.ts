// L3 — §47's peak long-run alternation, a post-pass over the built weeks.
// ADR-027 B4x, `ADR027-B4X-RECAL-WEEKCOPY`. Moved out of `lib/plan/ruleEngine.ts` unchanged.
import type { Day } from '@/lib/plan/days'
import type { GeneratorInput, Week, Session } from '@/types/plan'
import { GENERATION_CONFIG, raceDistanceKey } from '@/lib/plan/generationConfig'
import { sessionFloorsFor } from '@/lib/plan/sessionFloors'
import type { PaceGuide } from '@/lib/plan/paceBands'
import { dur } from '@/lib/plan/sessionDistance'
import { longRunOf, computeLongRunHrs } from '@/lib/engine/planner/longRunAccess'
import { sumWeeklyKm } from '@/lib/engine/planner/deliveredVolume'
import { withZ2CeilingCue } from '@/lib/plan/coachCues'

// CoachingPrinciples §47 — peak long-run alternation. Applied as a post-pass so
// the per-week loop stays simple. Walks peak-phase weeks from last to first and
// marks every other one as a step-back: drop race-pace catalogue specificity,
// reduce LR distance to ≤ PEAK_LR_STEPBACK_MAX_PCT of the peak-level distance,
// and rewrite the label / coach notes to a generic long run.
/**
 * Returns the week numbers it actually STEPPED BACK.
 *
 * STEPBACK-STALE-PEAK-01 — §47 sizes the step-back as a ratio of the peak long
 * run IT CAN SEE, and `applyLongRunProgressionCap` runs afterwards and can trim
 * that peak, so the ratio ends up measured against a number that no longer
 * exists (measured: a 166-minute step-back against a final peak of 206, 80.6%
 * against §47's 80% bound).
 *
 * ⚠️ THE SET IS RETURNED RATHER THAN RE-DERIVED, because a naive re-clamp was
 * tried and reverted: treating every SUB-PEAK week as a step-back breaks §35
 * and §24. Only the weeks this function chose are step-backs, and only this
 * function knows which those are — the §47 exception, the deload interaction
 * and the alternation parity all feed that choice.
 */
export function applyPeakLongRunAlternation(
  weeks: Week[],
  pace: PaceGuide,
  input: GeneratorInput,
): Set<number> {
  const steppedBack = new Set<number>()
  const peakWeekIdxs: number[] = []
  for (let i = 0; i < weeks.length; i++) {
    if (weeks[i].phase === 'peak' && weeks[i].type !== 'deload') peakWeekIdxs.push(i)
  }
  if (peakWeekIdxs.length < 2) return steppedBack  // single peak week — nothing to alternate

  // Find max peak-level LR distance to anchor the step-back fraction.
  // §47 + §80 (PEAK-LR-STEPBACK-MINUTES-01, Coaching Board 2026-09-13) — the peak
  // anchor is computed on BOTH axes, because a plan is anchored on one of them
  // and a beginner's is minutes.
  //
  // `peakMaxLrKm` alone used to decide this, via `distance_km ?? 0`. On a
  // duration-anchored plan every peak long run reads 0, so `peakMaxLrKm <= 0`
  // was unconditionally true and the function returned before doing anything:
  // **a beginner never received a peak long-run step-back week at all.** Willy:
  // denying the pre-taper recovery value purely because a runner's plan speaks
  // in minutes is the SESSION-KM silent-pass class, not a coaching choice.
  //
  // `duration_mins` is set by every long-run builder, so the minutes axis is
  // always complete; `distance_km` is present only when the plan is
  // distance-anchored. Both are computed and each step-back uses the axis its
  // own session is anchored on — never a conversion, which is what would put
  // one week reading "14 km" into a plan that otherwise speaks in minutes
  // (McMillan/Hutchinson: that breaks the runner's model of their own plan).
  const peakLrs = peakWeekIdxs
    .map(i => longRunOf(weeks[i]))
    .filter((l): l is { day: Day; session: Session } => l != null)
  const peakMaxLrKm   = Math.max(...peakLrs.map(l => l.session.distance_km  ?? 0), 0)
  const peakMaxLrMins = Math.max(...peakLrs.map(l => l.session.duration_mins ?? 0), 0)
  if (peakMaxLrKm <= 0 && peakMaxLrMins <= 0) return steppedBack

  // §47 only applies to plans whose peak long runs carry race-pace specificity (an MP or HM
  // finish). A plan whose peak long runs are flat Zone 2 does not have the back-to-back
  // overload risk this rule exists for, so alternation is skipped entirely.
  //
  // 🔴 THIS READ THE SESSION **LABEL** UNTIL 2026-11-16 — `label.includes('pace')` — WHICH IS
  // THE PATTERN ADR-018, INV-CLASS AND D-17 EXIST TO KILL, IN A **LOAD** RULE.
  //
  // `lr_segment_pace` is the producer's own stamp for "this long run finishes at a race pace"
  // (`lrSegPace`, in `planner/longRunPlace.ts` since ADR-027 B4r — it said "a few hundred lines up",
  // which was true inline and is now wrong twice). Reading it instead is the same move §47
  // Amendment 3 already made for the step-back week — *"identifies a step-back week by the
  // structural `week.peak_stepback` stamp rather than by the coach-note string"*.
  //
  // ⚠️ WHY IT MATTERED, and it is not tidiness: ANY change to a long run's label silently
  // switched this rule off. `GOALPACE-UNBENCHMARKED-MARATHON-01` found it by withholding goal
  // pace, which changes the label on **10,704 peak long runs** — among them **2,304 belonging to
  // unbenchmarked beginners**, who are the exact cohort §47 Amendment 1 was built for (Willy,
  // 2026-09-13: *"a beginner never received a peak long-run step-back week"*).
  //
  // 📐 MEASURED ZERO-DELTA BEFORE SHIPPING: across all **39,744** generated cohort-grid plans the
  // stamp and the label decide this gate **identically — 0 disagreements in either direction** —
  // and across all **92,384** peak long runs the two agree session by session.
  //
  // 🔻 WHAT THIS DOES NOT FIX, stated so it is not mistaken for closed: the stamp goes null under
  // a withholding too, so §120 Am. 4 is still blocked. That is a SCOPE question — should §47
  // require specificity at all? — and it is the chair's: `STEPBACK-SPECIFICITY-SCOPE-01`, with
  // option (b) measured at +3,456 plans. ⚠️ Also note the comment above said §47 skips 5K and 10K;
  // it does not, and never did (§25 prices their finish at goal pace), which is why that sentence
  // is gone rather than preserved.
  const anyPeakIsRacePace = peakWeekIdxs.some(i => {
    const lr = longRunOf(weeks[i])
    return lr ? lr.session.lr_segment_pace != null : false
  })
  // §47 Am. 4 part 2 (STEPBACK-SPECIFICITY-SCOPE-01, Coaching Board 2026-11-20, option b): a TIME-TARGET plan steps back
  // whether or not its peak long runs carry race pace, so withholding goal pace (§120 Am. 4) cannot switch the
  // step-back off for the unbenchmarked beginners §47 Am. 1 was built for. A finish goal still needs a segment.
  // Road distances only: the board measured 5K–marathon, and an ultra's back-to-back long runs are their own doctrine.
  const roadDistance = !['50K', '100K'].includes(raceDistanceKey(input.race_distance_km))
  if (!anyPeakIsRacePace && !(input.goal === 'time_target' && roadDistance)) return steppedBack

  const stepBackMaxKm = peakMaxLrKm * (GENERATION_CONFIG.PEAK_LR_STEPBACK_MAX_PCT / 100)
  const exceptionEligible = input.hard_session_relationship === 'love'
    && (input.injury_history ?? []).length === 0
    && input.training_age === '5yr+'
  let exceptionUsed = false
  // Whether the week AFTER this one was left peak-level. We walk backwards, so
  // it has already been decided. ADJACENCY, not parity — see below.
  let laterWeekIsPeakLevel = false

  // Walk from the end (last peak = peak-level) backwards, stepping back any week
  // that would otherwise sit next to a peak-level one.
  //
  // ⚠️ THIS USED TO BE `offset % 2` — EVEN peak-level, ODD step-back — and the
  // parity was wrong the moment the exception fired (fixed 2026-09-16,
  // LONG-RUNWAY-EARNS-PLAN-01).
  //
  // The exception lets an eligible runner carry ONE back-to-back peak set. On a
  // two-week peak phase, consuming it at the single odd offset produced exactly
  // one adjacent pair and matched the invariant. On a THREE-week peak phase it
  // skipped the only step-back the parity scheduled, leaving all three weeks
  // peak-level and therefore TWO adjacent pairs — one more than §47 permits. The
  // checker counts pairs; the producer counted positions, and the two only agreed
  // while the phase was two weeks long.
  //
  // Found by the sweep when §97's amendment made three-week peak phases reachable
  // at HM (9 plans in 15,973, all `hard_session_relationship: 'love'` +
  // `training_age: '5yr+'` + no injury — the exception's own preconditions). The
  // defect is older than that change; the change is what made it reachable.
  //
  // Stated the way the invariant states it: a week is stepped back when the week
  // after it is peak-level. That is the same question `isPeakLevel(prev) &&
  // isPeakLevel(curr)` asks, so producer and checker can no longer disagree about
  // parity — there is no parity left to disagree about (§97's own lesson: a
  // scarce resource should be PLACED, not discovered by arithmetic).
  for (let offset = 0; offset < peakWeekIdxs.length; offset++) {
    const idx = peakWeekIdxs[peakWeekIdxs.length - 1 - offset]
    const w = weeks[idx]

    // A week whose long run is below §47's peak-level share is not a peak long run, so it neither needs a step-back
    // nor forces one on the week before it. The walk used to treat the LAST peak week as peak-level unconditionally:
    // with peak long runs of 8.5 then 6.5 km it stepped the 8.5 down to 6.5, leaving two equal long runs that the
    // checker (rightly) reads as back-to-back peaks. Reached once §47 Am. 4 widened the rule to 5K/10K.
    const wLr = longRunOf(w)
    const isLevel = !!wLr && (wLr.session.distance_km != null
      ? peakMaxLrKm > 0 && wLr.session.distance_km + 0.01 >= peakMaxLrKm * (GENERATION_CONFIG.PEAK_LR_ALTERNATION_THRESHOLD_PCT / 100)
      : peakMaxLrMins > 0 && (wLr.session.duration_mins ?? 0) + 0.5 >= peakMaxLrMins * (GENERATION_CONFIG.PEAK_LR_ALTERNATION_THRESHOLD_PCT / 100))
    if (!isLevel) { laterWeekIsPeakLevel = false; continue }

    // No peak-level week directly after this one — nothing to alternate against.
    if (!laterWeekIsPeakLevel) {
      laterWeekIsPeakLevel = true
      continue
    }

    // Adjacent to a peak-level week. The eligible runner may carry ONE such pair.
    if (exceptionEligible && !exceptionUsed) {
      exceptionUsed = true
      laterWeekIsPeakLevel = true   // still peak-level: a later week must yield
      continue
    }

    const lr = longRunOf(w)
    if (!lr) continue

    // Which axis is THIS session anchored on? §80 — a duration-anchored session's
    // prescription IS its time on feet, so the step-back is expressed in minutes
    // and `distance_km` stays absent. Anything else writes a kilometre figure
    // into a plan that never speaks in kilometres.
    const durationAnchored = lr.session.distance_km == null
    const precision = GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM
  // CB-SUBFLOOR-ADMIT-01 — resolved FOR THIS RUNNER. Was the flat
  // GENERATION_CONFIG.MIN_SESSION_DISTANCE_KM.long, which re-floored the long
  // run straight back up to 5 km after the cap above had just bounded it.
    const minLong = sessionFloorsFor(input.longest_recent_run_km).long

    let flooredKm: number | null = null
    let flooredMins: number | null = null
    if (durationAnchored) {
      if (lr.session.duration_mins == null || peakMaxLrMins <= 0) continue
      // The same PEAK_LR_STEPBACK_MAX_PCT, applied to the axis the plan uses.
      // No new numeric: the minutes floor is the km floor converted through the
      // runner's own easy pace, so the two axes carry one policy.
      const stepBackMaxMins = peakMaxLrMins * (GENERATION_CONFIG.PEAK_LR_STEPBACK_MAX_PCT / 100)
      const minLongMins = dur(minLong, pace.minPerKmEasy)
      flooredMins = Math.max(Math.round(Math.min(lr.session.duration_mins, stepBackMaxMins)), minLongMins)
    } else {
      if (peakMaxLrKm <= 0) continue
      const newKm = Math.min(lr.session.distance_km!, stepBackMaxKm)
      flooredKm = Math.max(Math.floor(newKm / precision) * precision, minLong)
    }

    // This week is now a step-back, so the week BEFORE it has nothing to
    // alternate against and may stay peak-level. Set here rather than at the top
    // of the branch deliberately: every `continue` above leaves the week
    // peak-level, and the flag must still say so when the trim could not happen.
    laterWeekIsPeakLevel = false
    // STEPBACK-STALE-PEAK-01 — record the week so the post-cap re-clamp knows
    // which weeks §47 actually stepped back. Only these are step-backs; a week
    // merely below peak is not (§35, §24).
    steppedBack.add(w.n)
    // §47 Am.3 — the STRUCTURAL signal. `INV-PLAN-PEAK-STEPBACK-VOLUME` matched
    // the coach-note string below until 2026-10-13, which is D-17 label-based
    // classification: the note is display copy and the enricher is allowed to
    // rewrite it. Stamped at the one place that decides a week is a step-back.
    w.peak_stepback = true

    // Rewrite the session: strip race-specific label, coach notes, and pace
    // segment fields; restore the standard "Long run — Zone 2" prescription.
    lr.session.label = 'Long run — Zone 2'
    lr.session.zone = 'Zone 2'
    if (durationAnchored) {
      lr.session.duration_mins = flooredMins!
    } else {
      lr.session.distance_km = flooredKm!
      lr.session.duration_mins = dur(flooredKm!, pace.minPerKmEasy)
    }
    lr.session.rpe_target = 4
    // GOALPACE-5K-01 (D5) — the note names "last week's peak", which is false when the week before was
    // BUILD: the first peak week can be the step-back, ahead of the peak (a permitted §47 pattern).
    const prevWeek = weeks[weeks.indexOf(w) - 1]
    lr.session.coach_notes = prevWeek?.phase === 'peak'
      ? ['Step-back week. Easy aerobic: let the legs absorb last week\'s peak before the next push.']
      : ['Step-back week. Easy aerobic, so the legs arrive fresh for next week\'s peak.']
    // §96 Am. 1: the step-back is now a wholly Zone 2 long run, so a runner who overdoes it gets the cue on it too.
    if (GENERATION_CONFIG.OVERDO_IS_A_BRAKE && input.hard_session_relationship === 'overdo') {
      lr.session.coach_notes = withZ2CeilingCue(lr.session.coach_notes)
    }
    delete (lr.session as any).lr_segment_pace
    // §47's own contract, one field late: "drop race-pace catalogue
    // specificity". It dropped the label, the zone, the notes and the segment
    // pace — and left `catalogue_id` pointing at `mp_long_run` /
    // `hm_pace_long_run` on a session it had just rewritten into a plain Zone 2
    // long run. ADR-018 makes that id the session→row join, so the plan was
    // carrying a row identity its prescription no longer matched.
    //
    // Latent rather than live TODAY, and the reason is worth recording: the one
    // surface that would render the MP segment (`composeSession`) derives
    // `isMpLong` from the LABEL, which §47 does rewrite. So the join is wrong and
    // nothing currently reads it wrongly — which is exactly how this bites later,
    // because ADR-018's whole direction of travel is re-keying label heuristics
    // onto `catalogue_id`. Found while broadening INV-PLAN-LR-SEGMENT-RECORDED.
    delete (lr.session as any).catalogue_id

    // CoachingPrinciples §9 — long must remain ≥ minRatio × any easy. After
    // reducing the LR, clamp easy runs in this week so the ratio survives.
    const minRatio = GENERATION_CONFIG.LONG_RUN_MIN_RATIO_VS_EASY
    const minEasy = sessionFloorsFor(input.longest_recent_run_km).easy
    // The fourth `distance_km` gate on this path, and the one that would have
    // made the fix above cosmetic: it `continue`d past every duration-anchored
    // easy run, so §9's ratio would have been restored for distance-anchored
    // plans only — exactly the cohort that never needed it. Clamped on the same
    // axis the session is anchored on, from the same ratio.
    const easyCeilingFloored = flooredKm != null
      ? Math.floor((flooredKm / minRatio) / precision) * precision
      : null
    const easyCeilingMins = flooredMins != null
      ? Math.round(flooredMins / minRatio)
      : null
    const minEasyMins = dur(minEasy, pace.minPerKmEasy)
    for (const [d, s] of Object.entries(w.sessions) as [Day, Session | undefined][]) {
      if (!s) continue
      if (d === lr.day) continue
      if (s.type !== 'easy') continue
      if (s.distance_km != null) {
        if (easyCeilingFloored == null) continue
        if (s.distance_km > easyCeilingFloored) {
          const newEasy = Math.max(easyCeilingFloored, minEasy)
          s.distance_km = newEasy
          s.duration_mins = dur(newEasy, pace.minPerKmEasy)
        }
      } else if (s.duration_mins != null && easyCeilingMins != null) {
        if (s.duration_mins > easyCeilingMins) {
          s.duration_mins = Math.max(easyCeilingMins, minEasyMins)
        }
      }
    }
  }

  // Recompute weekly_km and long_run_hrs on touched weeks.
  for (const idx of peakWeekIdxs) {
    weeks[idx].weekly_km = sumWeeklyKm(weeks[idx].sessions, pace)
    weeks[idx].long_run_hrs = computeLongRunHrs(weeks[idx].sessions, pace)
  }
  return steppedBack
}
