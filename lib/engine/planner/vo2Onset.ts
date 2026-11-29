// ADR-027 L3 — §5: VO2max onset must leave VO2MAX_ONSET_MIN_ADAPTATION_WEEKS of build/peak
// before the taper (CD-16, CD-22, V2-SWAP-RESIZE-01, V2-SWAP-S22-01).
//
// B4j of the strangler. The `applyV2Vo2MaxOnsetTiming` body below is BYTE-IDENTICAL to
// `lib/plan/ruleEngine.ts` at `7d00af3d` apart from two declared edits — the added `export`, and
// the three lines that now read the deadline from the owner below instead of recomputing it — and
// the old copy is DELETED in the same commit.
//
// 🔴 PARITY IS NOT EVIDENCE FOR THIS FILE, AND THAT IS MEASURED, NOT ASSUMED. The pass is
// unreached by every corpus: **0 of 39,744 `cohortGrid` plans, 0 of `targetedGrid`'s 6,164, 0 of
// `targetedGridExtra`'s 20** — neither `V2-vo2max-onset-timing` nor `V2-vo2max-onset-unreachable`
// appears once. An IDENTICAL parity run says nothing about code it never ran, so the evidence for
// this move is the byte-identity above (which holds for every input, not for 6,210) plus
// `lib/plan/vo2maxOnsetPlacement.test.ts`, whose CD-22 arm does reach the unreachable branch. The
// swap branch itself remains inert — `V2-SWAP-INERT-01`, filed, not discovered here.
//
// 🔴 AND THE §5 DEADLINE HAD TWO PRODUCERS, AGREEING BY COMMENT. `vo2MustOpenBuild` inside
// `buildWeekSessions` carried the identical arithmetic under the note *"Mirrors
// applyV2Vo2MaxOnsetTiming's arithmetic deliberately — same inputs, same answer"*, which is
// `DELOAD-OWNER-01`'s shape exactly: a sentence where a mechanism belongs. `vo2MaxOnsetDeadlineWeekN`
// is now the single owner and both producers call it.
//
// ⚠️ COUNTED BY ROLE, NOT BY NAME. `VO2MAX_ONSET_MIN_ADAPTATION_WEEKS` has four readers in code:
// the two producers above, plus `invariants.ts` (`INV-PLAN-VO2MAX-ONSET`) and
// `engine/verifier/verifyPlan.ts`. Those two are CHECKERS and are deliberately NOT routed here —
// both derive the window from the PLACED sessions, and a checker that shares its producer's
// predicate cannot catch the producer being wrong. Routing them would have looked like tidying and
// blinded two gates.

import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import { classifyStimulus } from '@/lib/plan/sessionRole'
import { appendCoachNote } from './coachNotes'
import type { Day } from '@/lib/plan/days'
import type { Phase, RuleAdjustment, Session, Week } from '@/types/plan'

/**
 * §5's adaptation deadline: the latest plan week (1-based) in which the first VO2max session may
 * land. `weekN <= deadline` is compliant.
 *
 * Returns `null` only when the plan has no taper phase, which is the one input on which neither
 * caller can compute an answer. Every other guard stays with its caller VERBATIM, because the two
 * sites guard differently — V2 refuses below week 1 and records `V2-vo2max-onset-unreachable`
 * against the build start (CD-22); `vo2MustOpenBuild` compares against the build start to decide
 * whether to construct the plan compliant instead. Folding either guard in here would change one
 * of them, and the whole point of the extraction is that the NUMBER is shared and the POLICY is not.
 */
export function vo2MaxOnsetDeadlineWeekN(totalWeeks: number, phases: Phase[]): number | null {
  const taperPhase = phases.find(p => p.name === 'taper')
  if (!taperPhase) return null
  const taperWeeks = (totalWeeks - taperPhase.start_week) + 1
  return totalWeeks - taperWeeks - GENERATION_CONFIG.VO2MAX_ONSET_MIN_ADAPTATION_WEEKS
}

// V2 — VO2max onset must allow at least VO2MAX_ONSET_MIN_ADAPTATION_WEEKS
// weeks of build/peak before taper. Applies only to races ≤ 21km — the
// catalogue does not produce vo2max sessions for marathon+ (no rows with
// distance_eligibility containing MARATHON/50K/100K), so the rule is a no-op
// for those distances.
//
// Resolution: if the first vo2max session lands later than the deadline,
// swap day-positions with the latest non-VO2 quality session that sits at or
// before the deadline. Preserves total quality count and weekday placements.
export function applyV2Vo2MaxOnsetTiming(
  weeks: Week[],
  raceDistanceKm: number,
  phases: Phase[],
  adjustments: RuleAdjustment[],
  /** V2-SWAP-RESIZE-01 — re-size a relocated session for its new week's phase.
   *  Supplied by the caller so the resize runs through the SAME constructor
   *  that sized it originally. Optional so existing tests keep compiling; when
   *  absent the swap behaves as it did before (dose not corrected). */
  resizeForPhase?: (session: Session, week: Week, day: Day) => void,
  /** §79 vs §5 — is this plan week inside the intensity re-entry window's
   *  protected QUALITY weeks? Supplied by the caller because the window is
   *  plan-level state this function has no other route to. */
  isReentryProtectedWeek?: (weekN: number) => boolean,
): void {
  if (raceDistanceKm > 21) return  // V2 limited to short races per spec

  // Earliest week index (0-based) where the first vo2max session is allowed
  // to land. weekN <= deadline ⇒ compliant.
  //
  // 🔴 DECLARED EDIT (B4j). This used to recompute the deadline inline, as did `vo2MustOpenBuild`
  // in `buildWeekSessions` — two producers of one number, reconciled by a comment. The arithmetic
  // is unchanged; `vo2MaxOnsetDeadlineWeekN` now owns it and the `< 1` refusal stays here, because
  // it is this function's policy and not the other caller's.
  const deadlineWeekN = vo2MaxOnsetDeadlineWeekN(weeks.length, phases)
  if (deadlineWeekN == null) return
  if (deadlineWeekN < 1) return  // plan too short — nothing to enforce

  // Scan for the first vo2max session and the latest pre-deadline non-vo2 quality.
  let firstVo2Pos: { weekIdx: number; day: Day } | null = null
  for (let i = 0; i < weeks.length; i++) {
    for (const [d, s] of Object.entries(weeks[i].sessions) as [Day, Session | undefined][]) {
      if (s && s.type === 'quality' && classifyStimulus(s) === 'vo2max') {
        firstVo2Pos = { weekIdx: i, day: d }
        break
      }
    }
    if (firstVo2Pos) break
  }
  if (!firstVo2Pos) return  // catalogue produced no vo2max for this plan
  if (weeks[firstVo2Pos.weekIdx].n <= deadlineWeekN) return  // already compliant

  const fromWeek = weeks[firstVo2Pos.weekIdx]

  // SC-07 / CD-16 + CD-22 (2026-08-20) — THE OLD EARLY-RETURN IS DELETED.
  //
  // It read: if the first vo2max session is in peak, log "No swap — catalogue
  // places VO2max only in peak phase for this race distance" and accept the
  // late placement. That sentence was true when it was written and is now
  // false: the three vo2max rows are build-eligible and the build rotation
  // selects them (see buildRotationCategories). Leaving a stale excuse in the
  // record is worse than no record — it explains the plan with a constraint
  // that no longer exists, and it is why this sat unexamined for months.
  //
  // The swap below now has somewhere to swap FROM, so it runs.

  // Can this plan's geometry contain the adaptation window at all? The deadline
  // must fall at or after the first week that carries a quality session — i.e.
  // build start. Below 12 weeks it does not: for an 11-week 10K the deadline is
  // W4 while build begins W5, so the window lands in base phase, where there is
  // no quality to move. 5K.min_weeks is 8 and 10K.min_weeks is 10, so these are
  // SUPPORTED plan lengths, not edge cases.
  //
  // CD-22: the window is BINDING WHERE REACHABLE and EXPLICITLY RECORDED WHERE
  // NOT. Not lowered to 4 to make short plans pass — the adaptation window is a
  // physiological quantity and does not shrink because the runner chose a
  // shorter plan (Seiler). Not thrown either: refusing to generate a plan a
  // runner legitimately asked for, over a window that plan cannot geometrically
  // contain, is a crash rather than enforcement (Hutchinson).
  //
  // Same shape, same treatment, third time: CD-20 recorded the withheld second
  // quality session; CD-21 exempted maintenance plans from the §1 ceiling.
  const buildStartWeekN = phases.find(p => p.name === 'build')?.start_week
  if (buildStartWeekN != null && deadlineWeekN < buildStartWeekN) {
    adjustments.push({
      rule:           'V2-vo2max-onset-unreachable',
      violation:      `First VO2max session is in week ${fromWeek.n}; the adaptation window needs it by week ${deadlineWeekN}.`,
      resolution:     `Plan is ${weeks.length} weeks: too short to contain a ${GENERATION_CONFIG.VO2MAX_ONSET_MIN_ADAPTATION_WEEKS}-week VO2max adaptation window, because week ${deadlineWeekN} falls in the base phase (build starts week ${buildStartWeekN}) where no quality session exists. The VO2max sessions are kept for their other value; expect them to sharpen rather than to build a new ceiling. A ${weeks.length + (buildStartWeekN - deadlineWeekN)}-week plan would fit the full window.`,
      weeks_affected: [fromWeek.n],
    })
    return
  }

  // Find latest non-vo2 quality session at or before deadline week. Restrict
  // swap candidates to sessions whose stimulus rank is at or above tempo (rank
  // 4) — pulling a low-rank aerobic session forward into the deadline weeks
  // is a no-op for the V2 rationale (the runner still doesn't get vo2max
  // adaptation early enough). Threshold/race-pace sessions provide useful
  // adaptation overlap and are physiologically suitable in either week slot.
  let swapTarget: { weekIdx: number; day: Day } | null = null
  for (let i = weeks.length - 1; i >= 0; i--) {
    if (weeks[i].n > deadlineWeekN) continue
    if (weeks[i].type === 'race' || weeks[i].type === 'deload') continue
    for (const [d, s] of Object.entries(weeks[i].sessions) as [Day, Session | undefined][]) {
      if (!s || s.type !== 'quality') continue
      const stim = classifyStimulus(s)
      if (stim === 'vo2max') continue
      if (!stim) continue
      const rank = GENERATION_CONFIG.STIMULUS_RANK[stim]
      if (rank < GENERATION_CONFIG.STIMULUS_RANK.tempo) continue
      swapTarget = { weekIdx: i, day: d }
      break
    }
    if (swapTarget) break
  }
  if (!swapTarget) return  // no suitable swap candidate — leave plan unchanged

  // §79 vs §5, SECOND MECHANISM (2026-09-15). `vo2MustOpenBuild` is not the only
  // way §5 outranks the re-entry window — this swap relocates VO2max EARLIER to
  // meet the adaptation deadline, and it was landing it inside the very weeks
  // §79 withholds it from. The rotation had already placed the slot correctly
  // (index 1, clear of a 1-week window) and the swap pulled it back to index 0.
  //
  // The board ruled §79 wins that conflict. A swap that would put VO2max inside
  // the protected window is declined, exactly as an absent candidate is — §5's
  // window is then recorded unreachable by the CD-22 path below rather than
  // being met by overriding a tissue-tolerance rule.
  if (isReentryProtectedWeek?.(weeks[swapTarget.weekIdx].n)) return

  const toWeek = weeks[swapTarget.weekIdx]
  const vo2Session     = fromWeek.sessions[firstVo2Pos.day]!
  const targetSession  = toWeek.sessions[swapTarget.day]!

  // Swap session objects between the two day-slots. Update IDs to match new
  // (week, day) so deterministic-ID invariant (INV-PLAN-009) survives.
  vo2Session.id    = `w${toWeek.n}-${swapTarget.day}`
  targetSession.id = `w${fromWeek.n}-${firstVo2Pos.day}`
  toWeek.sessions[swapTarget.day]   = vo2Session
  fromWeek.sessions[firstVo2Pos.day] = targetSession

  // V2-SWAP-RESIZE-01 (Coaching Board 2026-09-15) — A RELOCATED SESSION MUST BE
  // RE-SIZED FOR THE PHASE IT NOW SITS IN.
  //
  // Updating `id` and nothing else was the whole defect. Several row families
  // are sized by fitness x PHASE — `progressive_tempo` from
  // PROGRESSIVE_TEMPO_MAIN_MINS (intermediate: build 24 / peak 28 / taper 20),
  // and every `pacedRepPlan` row from its WORK_TARGET band — so moving the
  // object across a phase boundary left it carrying the OLD block's dose.
  // Measured: 64 plans in a 2,916-input probe, all `progressive_tempo`, a build
  // dose (24 min main, 43 min stated) sitting in a peak week that needs 28/~48.
  // `INV-PLAN-STRUCTURED-SESSION-DURATION-COHERENT` (§8) fired on every one.
  //
  // Latent on main until now only because §79's re-entry window was inert, so
  // VO2max landed early and this swap rarely had to run.
  //
  // The board's amendment is that re-sizing goes through THE SAME SIZER the
  // constructor uses, inheriting its floor protections rather than growing a
  // second, bespoke resize path (Willy/Sims). `resizeForPhase` is therefore a
  // callback onto `makeQualitySession` supplied by the caller — this function
  // stays ignorant of pace/zone construction detail, and there is exactly one
  // implementation of "how big is this session in this phase" (D-08).
  //
  // Only the phase-dependent DOSE is adopted. Identity, label, coach notes and
  // the §1/Q2 threshold cue stay as they were: the session is the same session,
  // prescribed at the dose its new block calls for.
  //
  // ⚠️ CURRENTLY LATENT, AND SAID PLAINLY RATHER THAN IMPLIED LIVE. Measured
  // 2026-09-15: this swap branch fires on 0 of 2,304 varied inputs and 0 of the
  // 7,452-plan cohort grid — the plan is either already compliant or the window
  // is geometrically unreachable (346 of 2,304, recorded as
  // V2-vo2max-onset-unreachable). The swap only comes alive once §79's re-entry
  // window is repaired (QUALITY-ONSET-ORDER-01), because withholding VO2max is
  // what pushes the first VO2max session past the §5 deadline. So this re-size
  // changes no plan today; it is the prerequisite that stops the onset repair
  // shipping a build dose into a peak week. Filed as V2-SWAP-INERT-01.
  if (resizeForPhase) {
    resizeForPhase(vo2Session, toWeek, swapTarget.day)
    resizeForPhase(targetSession, fromWeek, firstVo2Pos.day)
  }

  // §22 Amendment (Coaching Board 2026-09-15) — V2-SWAP-S22-01.
  //
  // `fromWeek` held a VO2max session, which satisfies §22's per-week check BY
  // EXEMPTION (`isVo2maxSession`). The swap replaces it with a threshold row
  // that is not exempt, so a week that was legal becomes illegal — measured at
  // 288 ERROR violations, a completely homogeneous cohort (144x 5K + 144x 10K,
  // all time-targeted, all returning runners with recent_quality_training
  // 'regular'). `ruleEngine.ts`'s own construct-compliant comment already said
  // late swapping "breaks §22"; nothing enforced it.
  //
  // The board rejected making §79 yield (it reinstates the very defect §79
  // exists for — a returning runner's first quality session at Zone 4-5) and
  // rejected making §5 yield (Willy: pushing VO2max later compresses the same
  // dose into fewer weeks, a density increase for the runner whose tissue is
  // already the limiting factor). Swapping with a race_pace partner instead
  // covers only 144 of the 288 — measured — so it is a tactic, not a rule.
  //
  // So the displaced session is EXEMPT from §22's per-week naming check, on
  // exactly the footing of the three exemptions §22 already grants (VO2max,
  // effort-governed §40b, mixed-anchor §85), and with their identical
  // justification: the PLAN-level `INV-PLAN-RACE-SPECIFIC-EXPOSURE-RATIO` still
  // holds the plan to a race-pace share, so exempting one week cannot let a
  // plan avoid race-specific work overall.
  //
  // Stamped STRUCTURALLY. A label or row-id test would be rewritten by the
  // enricher (D-17) — the same fault that silently killed the shakeout
  // invariant for months.
  targetSession.displaced_by_adaptation_window = true

  // Add the adaptation-window coach note onto the (now-earlier) vo2 session.
  appendCoachNote(
    vo2Session,
    'VO2max work requires 4–6 weeks to produce measurable adaptation. This session marks the start of that window.',
  )

  adjustments.push({
    rule:           'V2-vo2max-onset-timing',
    violation:      `First VO2max session was placed in week ${fromWeek.n}; latest compliant week is ${deadlineWeekN} (need ≥${GENERATION_CONFIG.VO2MAX_ONSET_MIN_ADAPTATION_WEEKS} adaptation weeks before taper).`,
    resolution:     `Swapped VO2max session to week ${toWeek.n} (${swapTarget.day}); displaced quality moved to week ${fromWeek.n}.`,
    weeks_affected: [fromWeek.n, toWeek.n].sort((a, b) => a - b),
  })
}
