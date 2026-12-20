// FREE — infrastructure. ADR-027 B4f (ADR027-B4F-LONGRUN-CAPS): L3's long-run cap passes.
//
// The four passes that decide how far the long run may go: §45's progression cap, §52's step-backs,
// §6 Am. 1's taper ceiling, and §47's ramped specificity floor. The first post-pass group to move,
// and the brick B4e existed to unblock.
//
// 🔑 THEY COULD NOT MOVE UNTIL THE ACCESSORS DID. ARCH-ENG-001 forbids L3 importing `ruleEngine.ts`,
// and every one of these called a long-run finder that was private to it — `applyLongRunProgressionCap`
// had its own `findLong`, `applyTaperLongRunCap` an inline `.find`. B4e made them one owner
// (`longRunAccess.ts`, eight implementations folded into one), and `dur` moved to `sessionDistance.ts`
// in the same wave. **This module imports only exported single owners; that is the whole precondition.**
//
// ── ⚠️ THE ORDER IS LOAD-BEARING AND ONE PASS RUNS TWICE ────────────────────────────────────
// `buildRulePlanOnce` calls them, in this order:
//    1. `applyLongRunStepBacks`          (§52 — the step-back weeks)
//    2. `applyLongRunProgressionCap`     (§45 — the week-on-week long-run ceiling)
//    3. `reclampPeakStepBacks`           (still in the old engine; §47's peak re-clamp)
//    4. `applyLongRunProgressionCap`     ← **AGAIN**, because step 3 can raise a long run back up
//    5. `applyTaperLongRunCap`           (§6 Am. 1 — no taper long run above the peak's)
// 🔻 The second call at step 4 is not redundant and is not a mistake: `reclampPeakStepBacks` re-reads
// the peak anchor and can lift a long run that step 2 had capped, so §45 has to be re-applied after
// it. **Moving the functions changes none of this** — the call sites stay where they are, and the
// order stays the old engine's until an orchestrator owns it. Recorded because a reader finding two
// calls to one pass will assume one of them is dead, and `S28-CAP-ORDER-01` is this repo's standing
// evidence that pass ordering is where its silent defects live.
//
// 🔴 `reclampPeakStepBacks` STAYED BEHIND IN B4f AND THE REASON GIVEN HERE WAS FALSE.
// This header said it "reads the peak-phase step-back SET that `buildRulePlanOnce` computes and
// threads through several other passes, so moving it means moving that state's owner too".
// 📐 It does not: `steppedBack` is a `ReadonlySet<number>` **parameter**. It moved in B4g, one wave
// later, with no state owner to follow. ⚠️ **I asserted an obstacle instead of reading the
// signature**, which is the day's miscount class in the opposite direction — a claim that something
// is harder than it is costs a brick rather than a correction.

import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
// ADR-027 B4i — §9/§40's long-run TIME cap, from its single owner. It was the second of three
// hand-written copies (`LONG-RUN-TIME-CAP-OWNER-01`), so V4 reads the owner and never re-derives.
import { longRunTimeCapMins } from '@/lib/plan/longRunTimeCap'
import { isLongRun } from '@/lib/plan/sessionRole'
// ⚠️ `sessionKm` is deliberately NOT imported: the comment at the §45 site warns against using
// that converter here, and importing it unused invited exactly that. Found by code review.
import { sessionKmOrZero, sessionKmSelfPaced, roundDistance, dur } from '@/lib/plan/sessionDistance'
import { longRunOf, longRunSessionOf, computeLongRunHrs } from './longRunAccess'
import { sumWeeklyKm } from './deliveredVolume'
import { DAY_ORDER, type Day } from '@/lib/plan/days'
import { isDeloadWeekObject } from '@/lib/plan/deloadCadence'
import type { PaceGuide } from '@/lib/plan/paceBands'
import type { GeneratorInput } from '@/types/plan'
import type { Phase, Session, Week } from '@/types/plan'
import type { GeneratorPhase as PhaseType } from '@/types/plan'
import type { SessionFloors } from '@/lib/plan/sessionFloors'
import type { RuleAdjustment } from '@/types/plan'

/**
 * §6 Amendment 1 — cap each taper week's long run at the peak phase's long run.
 *
 * Reduces DISTANCE and re-derives duration through the same easy pace the week
 * was sized with, then restates `weekly_km` from the sessions (§90's "the runner
 * sees sumWeeklyKm, not the curve").
 *
 * ⚠️ NEVER reduces below the point where the long run stops being the longest
 * run of the week. §9's ratio (`LONG_RUN_MIN_RATIO_VS_EASY`) still binds, and a
 * cap that satisfied §6 by breaking §9 would be trading one inversion for
 * another. Where both cannot hold, §9 wins and the residual is left — the same
 * honest-residual pattern §34 sets.
 */
export function applyTaperLongRunCap(weeks: Week[], pace: PaceGuide): void {
  const peakLr = Math.max(0, ...weeks
    .filter(w => w.n > 0 && w.phase === 'peak' && w.type !== 'deload' && w.type !== 'race')
    .map(w => {
      const s = longRunSessionOf(w)
      return s ? sessionKmOrZero(s, pace.minPerKmEasy) : 0
    }))
  if (peakLr <= 0) return

  const tol = GENERATION_CONFIG.TAPER_LR_VS_PEAK_TOLERANCE_KM
  const ratio = GENERATION_CONFIG.LONG_RUN_MIN_RATIO_VS_EASY

  for (const w of weeks) {
    if (w.n <= 0 || w.phase !== 'taper' || w.type === 'race') continue
    const entry = longRunOf(w)
    if (!entry) continue
    const { day, session: long } = entry
    // 🔴 THIS USED TO READ `if (long.distance_km == null) continue`, SO THE CAP
    // NEVER RAN ON A DURATION-ANCHORED PLAN — and beginners are 95.8%
    // duration-anchored (SESSION-KM-01). Measured on a real stored plan: its
    // peak long runs carried `distance_km: 14.5` and its TAPER long runs carried
    // `distance_km: null, duration_mins: 126`, so §6 Amendment 1's cap bailed out
    // and the taper shipped 15.5 km against a 14.5 km peak.
    //
    // Third-plus occurrence of the `LR-CAP-BLIND-01` class: a ratified rule made
    // inert for one cohort by a `distance_km`-shaped hole. `sessionKmSelfPaced`
    // is the single owner of "how far is this session" and answers for both
    // anchors (Coaching Board LR-TAPER-BUMP-01, 2026-10-09).
    const longKm = sessionKmOrZero(long, pace.minPerKmEasy)
    if (!(longKm > 0)) continue
    if (longKm <= peakLr + tol) continue

    // §9's floor: the long run must stay at least `ratio` times the longest
    // other run in the week, or capping §6's inversion creates §9's.
    const longestOther = Math.max(0, ...(Object.entries(w.sessions) as [Day, Session | undefined][])
      .filter(([d, sn]) => d !== day && !!sn && sn.type !== 'rest' && sn.type !== 'strength')
      .map(([, sn]) => sessionKmOrZero(sn!, pace.minPerKmEasy)))
    const floorFromRatio = longestOther * ratio
    const capped = Math.max(peakLr, floorFromRatio)
    if (capped >= longKm) continue

    const rounded = roundDistance(capped)
    // ⚠️ WRITE BACK TO THE ANCHOR THE SESSION ACTUALLY USES — the same
    // correction V4 carries, and for the same stated reason: "setting
    // `distance_km` on a duration-anchored session would flip a beginner's card
    // from minutes to kilometres and break §79/§80's metric contract". The old
    // write set `distance_km` unconditionally, which was unreachable for a
    // duration-anchored plan (the guard above bailed first) and would have
    // converted the anchor the moment that guard was fixed.
    w.sessions[day] = {
      ...long,
      ...(long.distance_km != null ? { distance_km: rounded } : {}),
      duration_mins: dur(rounded, pace.minPerKmEasy),
    }
    w.weekly_km = sumWeeklyKm(w.sessions, pace)
  }
}

// CoachingPrinciples §45 — long-run progression cap. Universal (all phases).
// Walks the plan after the per-week build and clamps any LR that jumps more
// than +20% / +5km from the prior week's LR. Step-back from a deload week is
// permitted up to the pre-deload distance (with §45 tolerance).
// CoachingPrinciples §9 (CD-9) — every Nth BUILD long run steps back so a runner
// isn't repeating the same long run for weeks. Build phase only: peak long runs
// are the culmination (and carry the §80 finish-goal floor), deloads already
// step the whole week back. Metric-agnostic (distance or duration).
export function applyLongRunStepBacks(weeks: Week[], pace: PaceGuide, minLongKm: number): void {
  const buildLRs: Array<{ session: Session; wIdx: number }> = []
  for (let i = 0; i < weeks.length; i++) {
    if (weeks[i].phase !== 'build' || isDeloadWeekObject(weeks[i])) continue
    const lr = longRunSessionOf(weeks[i])
    if (lr) buildLRs.push({ session: lr, wIdx: i })
  }
  const cadence   = GENERATION_CONFIG.LONG_RUN_STEPBACK_CADENCE_N
  const factor    = 1 - GENERATION_CONFIG.LONG_RUN_STEPBACK_PCT / 100
  const precision = GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM
  // CB-SUBFLOOR-ADMIT-01 — resolved FOR THIS RUNNER. Was the flat
  // GENERATION_CONFIG.MIN_SESSION_DISTANCE_KM.long, which re-floored the long
  // run straight back up to 5 km after the cap above had just bounded it.
  const minLong   = minLongKm
  const ratio = GENERATION_CONFIG.LONG_RUN_MIN_RATIO_VS_EASY
  const isDl = (i: number) => isDeloadWeekObject(weeks[i])
  const stepped = new Set<number>()   // a moved step-back must not land on one already taken (a cadence of 1)
  for (let j = 0; j < buildLRs.length; j++) {
    if ((j + 1) % cadence !== 0) continue  // every Nth: 3rd, 6th, …
    // §9 Amendment 6 (Coaching Board 2026-12-17, DELOAD-DELIVERED-REDUCTION-01) — never beside a deload. On the week
    // BEFORE one it makes two cut weeks in a row and the deload then delivers more than the week before it (§3); so it
    // moves one build long run earlier. If that week FOLLOWS a deload it would be a second easy week from the other
    // side (McMillan), so the step-back is skipped.
    const k = isDl(buildLRs[j].wIdx + 1) ? j - 1 : j
    if (k < 0 || stepped.has(k) || isDl(buildLRs[k].wIdx + 1) || isDl(buildLRs[k].wIdx - 1)) continue
    stepped.add(k)
    const s = buildLRs[k].session
    const w = weeks[buildLRs[k].wIdx]
    // §9 — the long run must stay the longest run of the week (≥1.25× easy).
    // Floor the step-back at that ratio; if there's no room to step back without
    // inverting the ratio, skip this week rather than violate.
    const maxEasy = Math.max(0, ...Object.values(w.sessions)
      .filter((x): x is Session => !!x && x.type === 'easy' && !isLongRun(x))
      .map(x => x.distance_km ?? x.duration_mins ?? 0))
    if (s.distance_km != null) {
      const floorKm  = maxEasy * ratio
      const steppedKm = Math.round((s.distance_km * factor) / precision) * precision
      if (steppedKm <= floorKm || steppedKm < minLong) continue
      s.distance_km   = steppedKm
      s.duration_mins = dur(s.distance_km, pace.minPerKmEasy)
    } else if (s.duration_mins != null) {
      const floorMins   = maxEasy * ratio  // easy measured in duration for these plans
      const steppedMins = Math.round(s.duration_mins * factor)
      if (steppedMins <= floorMins) continue
      s.duration_mins = steppedMins
    }
    w.weekly_km    = sumWeeklyKm(w.sessions, pace)
    w.long_run_hrs = computeLongRunHrs(w.sessions, pace)
  }
}

/**
 * §24 / §80 Amendment (PLAN-FITNESS-01, Coaching Board 2026-09-17) — THE
 * SPECIFICITY FLOOR RAMPS THROUGH BUILD INSTEAD OF STEPPING AT PEAK.
 *
 * Both floors were gated on `phase === 'peak'`. The floor itself was right —
 * §80 asks a finish-goal marathoner for 42.2 x 0.70 = 29.5 km — but it was only
 * REQUESTED in peak, and §45's +5 km/week cannot climb from §9's share (~11 km)
 * to 29.5 km in the two or three peak weeks that remain. Measured: M1, a first
 * marathon with a 24-WEEK RUNWAY, no injury and no time cap, peaked at 21 km —
 * 50% of race distance against a 30-32 km norm.
 *
 * ⚠️ THE LONG RUN WAS NEVER HELD DOWN BY §52 OR §9, which is where two earlier
 * diagnoses went wrong. It tracked §9's share for 14 of 19 weeks because nothing
 * asked it to do otherwise; §52's 60% ceiling was never within reach. The defect
 * is a floor arriving too late to be climbed to, not a cap holding it down.
 *
 * §45's progression cap still runs afterwards, so this changes WHEN the climb
 * starts, never how fast it is allowed to go.
 */
export function rampedSpecificityFloor(
  peakFloorKm: number, phase: PhaseType, weekN: number, phases: Phase[],
): number {
  if (phase === 'peak') return peakFloorKm
  if (phase !== 'build') return 0
  const build = phases.find(p => p.name === 'build')
  if (!build) return 0
  const span = Math.max(1, build.end_week - build.start_week + 1)
  const pos  = Math.min(1, Math.max(0, (weekN - build.start_week + 1) / span))
  const start = GENERATION_CONFIG.SPECIFICITY_RAMP_START_PCT / 100
  return peakFloorKm * (start + (1 - start) * pos)
}

/**
 * ⚠️ `minLongKm` is a PARAMETER, not a config read, since CB-SUBFLOOR-ADMIT-01.
 * It used to read `GENERATION_CONFIG.MIN_SESSION_DISTANCE_KM.long` directly —
 * the THIRD producer site on the flat floor — so it capped the week-on-week
 * progression correctly and then floored the result straight back up to 5 km,
 * re-creating the jump it had just removed. Measured: W2 2.9 km -> W3 4.97 km,
 * a 71% step, which `INV-PLAN-LR-PROGRESSION-CAP` caught the moment the flat
 * floor stopped masking it everywhere else.
 */
export function applyLongRunProgressionCap(
  weeks: Week[], pace: PaceGuide, floors: SessionFloors,
  // §45 Am. 3: the most an easy run on this day may grow to (the runner's weekday limit, in km at easy pace), or
  // null where the amendment does not apply (an injury history: §2 Am. 3 and ADR-022 govern that return; applied
  // there it moved the injury ramp tail's unactionable share 72% → 81%). Required, so neither caller can silently
  // keep dropping the removed kilometres.
  easyMaxKmForDay: ((day: Day) => number) | null,
  // FOUNDER-PLAN-REVIEW-02 F1: the distance §9 Am. 4–5's hold will give a week's long run (week n → km). The hold runs
  // last, so without it §45 measured growth from the engine's base share (11–12 km for a runner already doing 18) and
  // clipped the first build week. Absent: the long run as it stands.
  heldKmByWeek?: ReadonlyMap<number, number>,
): void {
  const capPct = GENERATION_CONFIG.LONG_RUN_PROGRESSION_CAP_PCT / 100
  const capAbs = GENERATION_CONFIG.LONG_RUN_PROGRESSION_CAP_ABS_KM
  const stepBackTol = 1 + GENERATION_CONFIG.LONG_RUN_DELOAD_STEP_BACK_TOLERANCE_PCT / 100
  const precision = GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM
  // CB-SUBFLOOR-ADMIT-01 — resolved FOR THIS RUNNER. Was the flat
  // GENERATION_CONFIG.MIN_SESSION_DISTANCE_KM.long, which re-floored the long
  // run straight back up to 5 km after the cap above had just bounded it.
  const minLong = floors.long


  for (let i = 1; i < weeks.length; i++) {
    const prev = weeks[i - 1]
    const curr = weeks[i]
    if (curr.type === 'race') continue

    const prevLR = longRunOf(prev)
    const currLR = longRunOf(curr)
    if (!prevLR || !currLR) continue

    // ⚠️ THIS USED TO BAIL OUT ON `distance_km == null`, WHICH MEANT §45 WAS
    // NEVER APPLIED TO A BEGINNER OR AN ULTRA (LR-CAP-BLIND-01, Coaching Board
    // 2026-09-16). A session is anchored EITHER by distance OR by duration, and
    // §79/§80 give duration to beginners AND to every race >= 50km — so the two
    // cohorts with the least margin for a long-run spike were the two the cap
    // silently skipped. `INV-PLAN-LR-PROGRESSION-CAP` carried the identical
    // bail-out, so nothing caught the omission either: one bug, two copies, and
    // the checker could not catch the producer because it shared the defect.
    //
    // Measured: 2,271 breaches across 1,568 plans (9.8% of the sweep). Worst
    // seen is a 14-week first marathon whose long run went 8.5km -> 26.0km,
    // +206%, to 2.9x the runner's lifetime longest — worse than the +185%
    // incident §45 was written to prevent.
    //
    // ⚠️ `sessionKmSelfPaced`, NOT `sessionKm(s, pace.minPerKmEasy)` — AND THE
    // FIRST CUT OF THIS FIX GOT IT WRONG, which parity caught.
    //
    // The two converters disagree for a duration-anchored session:
    // `sessionKmSelfPaced` uses the session's OWN pace band, `sessionKm` a
    // plan-level easy pace. Using one here and the other in
    // `INV-PLAN-LR-PROGRESSION-CAP` made producer and checker disagree about how
    // long the long run IS, so §45's deload-bounceback exemption fired on one
    // side and not the other and the checker failed plans the producer had
    // deliberately allowed. That is the producer/consumer split this file has
    // paid for repeatedly (D-16, TIER-OWNER-01, §47's positions-vs-pairs) —
    // reintroduced while fixing a different instance of it.
    //
    // The checker has no PaceGuide and therefore MUST use the self-paced
    // reading, so the producer uses it too. Agreement by construction, except where `heldKmByWeek` raises the
    // previous week (below): there the final §45 pass after the hold restores it.
    // ⚠️ The forecast raises the PREVIOUS week's reading only. Raising `prevPrevKm` as well measured 36 breaches in
    // 47,642 plans, where the real hold did not lift that week; read raw, the step-back and return arms below can only
    // be more conservative than the delivered plan. The final §45 pass after the hold (buildPlan) is what guarantees it.
    const own = sessionKmSelfPaced(prevLR.session)
    const prevKmOf = own == null ? null : Math.max(own, heldKmByWeek?.get(prev.n) ?? 0)
    const currKmOf = sessionKmSelfPaced(currLR.session)
    if (prevKmOf == null || currKmOf == null || prevKmOf <= 0 || currKmOf <= 0) continue

    // BOUNCEBACK EXEMPTION — from a deload OR from a long-run step-back.
    //
    // Returning to a distance the runner covered two weeks ago is not a spike:
    // chronic load has not moved. §45's tolerance already said this for deloads;
    // it did not know about `applyLongRunStepBacks`, which deliberately cuts
    // every Nth BUILD long run in a non-deload week.
    //
    // Without this, capping after the step-backs run would clamp every
    // bounceback and ratchet the long run permanently down — the same fatal
    // arithmetic D-21 records for volume deloads, where "the first organic
    // user's 14-week plan peaked in week 3".
    //
    // Detected STRUCTURALLY (prev long run shorter than the one before it)
    // rather than by re-deriving the step-back cadence, so the two cannot drift.
    const prevPrevLR = i >= 2 ? longRunOf(weeks[i - 2]) : null
    const prevPrevKm = prevPrevLR ? sessionKmSelfPaced(prevPrevLR.session) : null
    const prevWasStepBack = prevPrevKm != null
      && prev.type !== 'race'
      && prevKmOf < prevPrevKm - 0.01
    if (prev.type === 'deload' || prevWasStepBack) {
      if (prevPrevKm != null && currKmOf <= prevPrevKm * stepBackTol + 0.01) continue
    }

    // §45 Amendment 2 — the ABSOLUTE arm tapers on a small week. §9 already
    // sizes the long run as a share of weekly volume; this was the one part of
    // long-run prescription that ignored the week entirely, so +5km was a
    // sensible step on a 30km long run (+17%) and a different training stimulus
    // arriving in one week on a 6km one (+83%). Basis is the PRIOR week's
    // delivered volume — non-circular, since the current week's volume is partly
    // determined by the long run being capped.
    //
    // ⚠️ BASIS IS THE PRIOR LONG RUN, NOT THE PRIOR WEEK, AND THAT IS NOT A
    // WEAKENING — it is arithmetically the same rule on a stable input. §9 sizes
    // the build-phase long run at 30% of the week, so "15% of the week" IS "50%
    // of the long run". The week is NOT stable here: §45 runs mid-pipeline and
    // the long run is re-anchored (duration -> distance) afterwards, so
    // `prev.weekly_km` differs between the producer and the checker and the two
    // disagreed on 140 plans when this shipped on a weekly basis. `prevKmOf` is
    // the exact value the % arm already reads, so producer and checker cannot
    // drift — which is the whole lesson of LR-CAP-BLIND-01 (one bug, two
    // copies, checker blind because it shared the defect).
    const absArmKm = Math.min(
      capAbs,
      prevKmOf * GENERATION_CONFIG.LONG_RUN_ABS_STEP_MAX_PCT_OF_LR / 100,
    )
    const allowedJumpKm = Math.max(prevKmOf * capPct, absArmKm)
    // §45's one exception, applied where it binds (FOUNDER-PLAN-REVIEW-02 F2): after a deload the long run may return
    // to the pre-deload distance even when that is more than one step above the short week (the +5% is the
    // checker's slack, not a target: aimed at, a duration-anchored run rounded 0.02 km past it). The
    // early `continue` only exempted a week AT or below it; a week the plan wanted LONGER was clamped to the short week
    // plus one step, below where the runner already was (founder's plan: 23 → 15.5 → 20.5, the plan asked for 28.5).
    const returnKm = prev.type === 'deload' && prevPrevKm != null ? prevPrevKm : 0
    const maxAllowedKm = Math.max(prevKmOf + allowedJumpKm, returnKm)
    if (currKmOf - 0.01 > maxAllowedKm) {
      const newKm = Math.max(Math.floor(maxAllowedKm / precision) * precision, minLong)
      // WRITE BACK TO THE ANCHOR THE SESSION ACTUALLY USES. Setting
      // `distance_km` on a duration-anchored session would flip a beginner's
      // card from minutes to kilometres and break §79/§80's metric contract —
      // fixing a load bug by silently changing what the runner is shown.
      if (currLR.session.distance_km != null) {
        currLR.session.distance_km = newKm
        currLR.session.duration_mins = dur(newKm, pace.minPerKmEasy)
      } else {
        // SCALE THE DURATION BY THE KM RATIO rather than converting km -> minutes
        // with some pace. Distance and duration are proportional at a fixed
        // pace, so the ratio lands exactly on `newKm` under the SAME converter
        // the checker will use — no second pace is introduced, so none can drift.
        const mins = currLR.session.duration_mins
        if (mins != null && mins > 0) {
          currLR.session.duration_mins = Math.round(mins * (newKm / currKmOf))
        }
      }

      // CoachingPrinciples §9 — clamp easy runs so long-vs-easy ratio survives.
      const minRatio = GENERATION_CONFIG.LONG_RUN_MIN_RATIO_VS_EASY
      const minEasy = floors.easy
      const easyCeiling = newKm / minRatio
      const easyCeilingFloored = Math.floor(easyCeiling / precision) * precision
      // S9-RATIO-MINUTES-01 (§9 Amendment 2) — a duration-anchored easy run is
      // clamped in MINUTES from the capped long run's minutes. This loop used to
      // `continue` past every one of them, so the cap shortened a beginner's long
      // run after a deload and left the easy runs beside it untouched: measured
      // 157 min against two 156-min "easy" runs, 116 of 2,874 cohort plans. The
      // §47 step-back pass already did this (its "fourth gate" note); this is the
      // twin. Floored, so the ratio holds after rounding, and never below the
      // runner's easy floor. The minutes removed are not moved anywhere: the long
      // run may not grow past §45 to absorb them (Willy, binding).
      // The long run's minutes, whatever its anchor: a km long run beside minutes
      // easy runs is common, and both branches above wrote `duration_mins`.
      const lrMins = currLR.session.duration_mins
      const easyCeilingMins = lrMins != null ? Math.floor(lrMins / minRatio) : null
      const minEasyMins = dur(minEasy, pace.minPerKmEasy)
      for (const [d, s] of Object.entries(curr.sessions) as [Day, Session | undefined][]) {
        if (!s) continue
        if (d === currLR.day) continue
        if (s.type !== 'easy') continue
        if (s.distance_km == null) {
          if (easyCeilingMins != null && s.duration_mins != null && s.duration_mins > easyCeilingMins) {
            // A clamp only shortens: the easy floor can hold the run, never lengthen it.
            s.duration_mins = Math.min(s.duration_mins, Math.max(easyCeilingMins, minEasyMins))
          }
          continue
        }
        if (s.distance_km > easyCeilingFloored) {
          // The km twin of the minutes guard above: a clamp only shortens.
          const newEasy = Math.min(s.distance_km, Math.max(easyCeilingFloored, minEasy))
          s.distance_km = newEasy
          s.duration_mins = dur(newEasy, pace.minPerKmEasy)
        }
      }

      // §45 Amendment 3 (DELOAD-SECOND-STEP-01, Coaching Board 2026-12-09) — THE CAP TRIMS THE LONG RUN, NOT THE
      // WEEK. The kilometres removed from the long run go to this week's easy runs, each up to §9's ratio ceiling and
      // the runner's weekday limit; never to the long run (Willy's binding condition above) and never above what the
      // week held before the cap. Before this they were dropped: the founder's first build week fell 44 → 36.5 km
      // after a deload, and the week after climbed +21% to catch up.
      // Scoped to the first week after a deload, where the item lives: applied to every §45 trim it pushed a week
      // after a §47 step-back over +30% (2 plans) and a 3-day marathoner's easy run past 150 min (1).
      if (easyMaxKmForDay && currLR.session.distance_km != null && prev.type === 'deload') {
        let give = Math.floor((currKmOf - newKm) / precision + 1e-9) * precision
        // Never so far above the next week's longest easy run that it falls more than EASY_RUN_MAX_DROP_PCT
        // (the shape gate I6): without this the published sub-4 marathon went 11 → 8.5 km between build weeks.
        const next = weeks[i + 1]
        const nextLongestEasy = next && next.type !== 'deload' && next.type !== 'race' && next.phase !== 'taper'
          ? Math.max(0, ...Object.values(next.sessions).filter((x): x is Session => !!x && x.type === 'easy' && !isLongRun(x) && x.distance_km != null).map(x => x.distance_km!))
          : 0
        const nextWeekEasyCeiling = nextLongestEasy > 0
          ? Math.floor(nextLongestEasy / (1 - GENERATION_CONFIG.EASY_RUN_MAX_DROP_PCT / 100) / precision + 1e-9) * precision
          : Infinity
        const takers = (Object.entries(curr.sessions) as [Day, Session | undefined][])
          .filter((e): e is [Day, Session] => !!e[1] && e[0] !== currLR.day && e[1].type === 'easy' && !isLongRun(e[1]) && e[1].distance_km != null)
          .map(([d, s]) => {
            const g = Math.abs(DAY_ORDER.indexOf(d) - DAY_ORDER.indexOf(currLR.day))
            return { s, gap: Math.min(g, DAY_ORDER.length - g), max: Math.min(easyCeilingFloored, easyMaxKmForDay(d), nextWeekEasyCeiling) }
          })
        while (give >= precision - 1e-9) {
          const room = takers.filter(t => t.s.distance_km! + precision <= t.max + 1e-9)
          if (!room.length) break
          // Smallest first; on a tie the run farthest from the long run (§7: keep the largest sessions apart).
          const t = room.sort((a, b) => a.s.distance_km! - b.s.distance_km! || b.gap - a.gap)[0]
          t.s.distance_km = t.s.distance_km! + precision
          t.s.duration_mins = dur(t.s.distance_km, pace.minPerKmEasy)
          give -= precision
        }
      }

      curr.weekly_km = sumWeeklyKm(curr.sessions, pace)
      curr.long_run_hrs = computeLongRunHrs(curr.sessions, pace)
    }
  }
}

// ─── ADR-027 B4i (ADR027-B4I-TAPER-DEPTH) ────────────────────────────────────────────────────────
// §4's long-run repeat ceiling joins the four cap passes above, because it IS one: it is the only
// pass that can RAISE a long run, and §6 Am. 1 / §52 are the two ceilings it must not cross — both
// already owned here. (§9 Am. 4's hold in `longRunHold.ts` also raises a long run, and runs after this file.) 📐 It fires on **1,030 of 9,182 generated plans (11.2%)**, so parity means
// something for it. Keeping it in a module of its own would have put the §52 ratio cap and the §6
// Am. 1 taper ceiling in two places, which is the defect this layer exists to remove.
//
// ⚠️ IT RUNS AFTER ALL FIVE CALLS THE ORDER NOTE AT THE TOP OF THIS FILE ENUMERATES, and that
// note did not say so until code review. V4 is the only pass here that can RAISE a long run,
// so it is the one for which "after the caps" is load-bearing rather than incidental: it reads
// the §52 ratio and the §6 Am. 1 taper ceiling as already-settled bounds.
// 🔻 ONE LINE IS NOT BYTE-IDENTICAL TO THE PRE-MOVE BODY, STATED RATHER THAN QUIETLY DROPPED:
// `const distKey = raceDistanceKey(raceDistanceKm)` was dead BEFORE the move (verified against
// `HEAD`) and was the only consumer of the `raceDistanceKey` import. Both removed. Not the
// `race_pace_pct` case — that was a ratified VALUE read by nothing; this is an unused local.

// V4 — long run distance must not repeat identically across more than
// LR_MAX_CONSECUTIVE_REPEATS non-deload weeks. Walks the plan, tracks runs of
// identical LR distance through non-deload weeks, and increments by
// LR_REPEAT_INCREMENT_KM on the third (and subsequent) consecutive week.
// Capped per race-distance multiplier so we don't push a 10K plan to a 25km
// long run by accident.
//
// Deload weeks reset the counter (they intentionally drop) and are themselves
// never modified. Race week is excluded.
export function applyV4LongRunRepeatCeiling(
  weeks: Week[],
  input: GeneratorInput,
  pace: PaceGuide,
  adjustments: RuleAdjustment[],
): void {
  const raceDistanceKm = input.race_distance_km
  const incrementKm = GENERATION_CONFIG.LR_REPEAT_INCREMENT_KM
  const maxRepeats  = GENERATION_CONFIG.LR_MAX_CONSECUTIVE_REPEATS
  const cap = raceDistanceKm <= 21
    ? raceDistanceKm * GENERATION_CONFIG.LR_RACE_DISTANCE_MULT_SHORT
    : raceDistanceKm * GENERATION_CONFIG.LR_RACE_DISTANCE_MULT_LONG
  const precision = GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM

  // Time-based absolute cap (§9 + §40's 5K finish-goal tightening), from its single
  // owner — this was the second of three hand-written copies (LONG-RUN-TIME-CAP-OWNER-01).
  const timeCapMins: number = longRunTimeCapMins(input)

  // §52 long-run-as-fraction-of-weekly cap — V4 must not push LR above this
  // ratio. Mirrors LONG_RUN_MAX_PCT_OF_WEEKLY (60%).
  const lrMaxPctOfWeekly = GENERATION_CONFIG.LONG_RUN_MAX_PCT_OF_WEEKLY / 100

  // Streak state: tracks the last-seen non-deload LR distance and how many
  // consecutive non-deload weeks have carried that exact distance.
  let streakDist: number | null = null
  let streakCount = 0
  const incrementedWeeks: number[] = []

  for (let i = 0; i < weeks.length; i++) {
    const w = weeks[i]
    if (w.type === 'race') continue
    // §6 Am.1 / LR-TAPER-BUMP-01 (Coaching Board 2026-10-09) — V4 may only
    // increment in the phases its OWN rationale names. It previously iterated
    // every week and skipped only deloads, so it incremented TAPER long runs,
    // which §6 Amendment 1 forbids: "a taper week's long run MUST NOT exceed the
    // longest long run of the peak phase".
    //
    // ⚠️ `continue` WITHOUT resetting the streak, and the honest note is that
    // this is a NO-OP TODAY: no eligible phase follows the taper (race is also
    // excluded), so nothing downstream can observe the difference. Falsified —
    // making this arm reset the streak leaves every test green. Preserving the
    // streak is the behaviour that would still be right if a post-taper eligible
    // phase ever existed; it is a choice, not a proven requirement, and it is
    // recorded as one rather than defended with a reason the code cannot show.
    if (!GENERATION_CONFIG.LR_REPEAT_ELIGIBLE_PHASES.includes(w.phase ?? '')) continue

    if (w.type === 'deload') {
      // Deload resets the streak — the post-deload week starts fresh.
      streakDist = null
      streakCount = 0
      continue
    }
    const lr = longRunOf(w)
    // ⚠️ READS THE SESSION'S SIZE, NOT ITS `distance_km` FIELD (V4-ANCHOR-01,
    // 2026-09-19). This gate was `lr.session.distance_km == null`, and a
    // session is anchored EITHER by distance OR by duration — beginners and
    // ultra runners get duration-anchored long runs (§79/§80, time on feet),
    // so `distance_km` is null and V4 reset the streak and moved on. The rule
    // it enforces is written "LR_MAX_CONSECUTIVE_REPEATS non-deload weeks",
    // not "distance-anchored weeks", and it had never once run on the cohort
    // the founder ranks first.
    //
    // Measured before the fix: the duration-anchored exit was **81% of every
    // exit V4 took** — 17,268 skips against 380 fires on a 1-in-7 sample of
    // the cohort grid.
    //
    // ⚠️ AND THE OBVIOUS CONCLUSION FROM THAT NUMBER IS WRONG, so it is
    // recorded here rather than left for someone to re-derive. 81% of exits
    // sounds like most of the repeats; it is not. Plans carrying 3+ identical
    // consecutive long runs measured **30.3% duration-anchored against 30.4%
    // distance-anchored before the fix — indistinguishable** — because where
    // V4 already ran it was being blocked by the §40/§9 time cap and the
    // long-run ceiling anyway. After the fix the duration-anchored rate moves
    // **30.3% -> 27.8%**, distance-anchored unchanged at 30.4%.
    //
    // So this is a CORRECTNESS fix — a rule now applies to the cohort it
    // always claimed to cover — and buys 2.5pp, not the 81% the exit counter
    // suggests. **The residual 27.8% is V4 being weak everywhere, which is a
    // separate coaching-level question and is NOT fixed here.**
    //
    // Third occurrence of this exact class: LR-CAP-BLIND-01 (§45's cap) and
    // SESSION-KM-01/02 are the same `distance_km`-shaped hole.
    const lrKm = lr ? sessionKmSelfPaced(lr.session) : null
    if (!lr || lrKm == null) {
      streakDist = null
      streakCount = 0
      continue
    }
    const dist = lrKm
    if (streakDist != null && Math.abs(dist - streakDist) < 0.05) {
      streakCount++
      if (streakCount > maxRepeats) {
        // Increment this week's LR. The streak's tracked distance also
        // advances so subsequent weeks compare against the new floor.
        const proposed = dist + incrementKm
        const newKm = Math.min(
          Math.round(proposed / precision) * precision,
          Math.floor(cap / precision) * precision,
        )
        if (newKm <= dist + 0.01) continue  // capped out; no-op

        // Safety guards — V4 must not break other invariants. If applying
        // the increment would breach any of these, skip this week (the
        // repeat continues, but no other rule fires).
        const newWeekly = w.weekly_km + (newKm - dist)
        const newLrMins = newKm * pace.minPerKmEasy
        if (newLrMins > timeCapMins) continue                      // §40/§9 absolute time cap
        if (newKm / newWeekly > lrMaxPctOfWeekly + 0.005) continue // §52 LR/weekly cap (0.005 tolerance for rounding)
        // S9-RATIO-MINUTES-01 — an increment must lengthen the run ON THE AXIS IT
        // USES. `dist` is self-paced (the session's own pace band) and the new
        // minutes are priced at the plan's easy pace, so on a duration-anchored
        // long run the "increment" could come out SHORTER: measured 420 → 416 min
        // on a 100K plan, which then sat under §9's ratio beside a 336-min easy run.
        if (lr.session.distance_km == null && lr.session.duration_mins != null
            && dur(newKm, pace.minPerKmEasy) <= lr.session.duration_mins) continue

        // WRITE BACK TO THE ANCHOR THE SESSION ACTUALLY USES — the same
        // correction, and the same wording, as §45's cap at
        // `applyLongRunProgressionCap`. Setting `distance_km` on a
        // duration-anchored session would flip a beginner's card from minutes
        // to kilometres and break §79/§80's metric contract.
        if (lr.session.distance_km != null) {
          lr.session.distance_km = newKm
        }
        lr.session.duration_mins = dur(newKm, pace.minPerKmEasy)
        w.weekly_km = sumWeeklyKm(w.sessions, pace)
        w.long_run_hrs = computeLongRunHrs(w.sessions, pace)
        streakDist = newKm
        streakCount = 1  // fresh streak so the increment doesn't fire again next week
        incrementedWeeks.push(w.n)
      }
    } else {
      streakDist = dist
      streakCount = 1
    }
  }

  if (incrementedWeeks.length > 0) {
    adjustments.push({
      rule:           'V4-long-run-repeat-ceiling',
      violation:      `Long run distance repeated identically across more than ${maxRepeats} consecutive non-deload weeks.`,
      resolution:     `Incremented long run by ${incrementKm} km on weeks ${incrementedWeeks.join(', ')} (capped at race × ${raceDistanceKm <= 21 ? GENERATION_CONFIG.LR_RACE_DISTANCE_MULT_SHORT : GENERATION_CONFIG.LR_RACE_DISTANCE_MULT_LONG}).`,
      weeks_affected: incrementedWeeks,
    })
  }
}

/**
 * §9 + §40 — the long run's ABSOLUTE TIME cap, resolved by `longRunTimeCapMins`
 * (LONG-RUN-TIME-CAP-OWNER-01), with §9 Am. 3's back/plantar ceiling inside it.
 *
 * 🔴 THIS SAID "§45 — the long-run progression cap" ON ITS FIRST CUT AND THAT IS A DIFFERENT
 * FUNCTION IN THIS SAME FILE: `applyLongRunProgressionCap`, 343 lines above. Two exports both
 * claiming §45 is exactly the confusion a family owner is supposed to remove. Caught by code
 * review; the body's own comment had said §9/§40 all along.
 *
 * Moved out of `ruleEngine.ts` by ADR-027 B4n: the §114
 * seam ends ON this call, so it had to come too, and this file already owns the long-run cap
 * family (`applyTaperLongRunCap`, `applyLongRunStepBacks`, `applyLongRunProgressionCap`,
 * `applyV4LongRunRepeatCeiling`). One caller stays in `ruleEngine.ts` and imports it — the
 * shared-owner shape, not an export from the seam. Body byte-identical to `40f3aa77`.
 */
export function applyLongRunCap(distKm: number, paceMinPerKm: number, input: GeneratorInput): number {
  let result = distKm
  // Absolute cap per race distance (CoachingPrinciples §9 — protects against
  // unrealistic time-on-feet for the race).
  // §9 + §40, resolved by their single owner (LONG-RUN-TIME-CAP-OWNER-01). This was
  // spelled out here and once more in the maintenance path; §122 needed it a third time.
  const absCapMins: number = longRunTimeCapMins(input)
  if (paceMinPerKm > 0 && result * paceMinPerKm > absCapMins) {
    result = absCapMins / paceMinPerKm
  }
  // The back / plantar fasciitis ceiling (§9 Am. 3) is applied by `longRunTimeCapMins` above; it
  // was a literal 120 here until 2026-10-28.
  return result
}
