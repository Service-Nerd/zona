// FREE — infrastructure. ADR-027 B4k (ADR027-B4K-VOLUME-QUALITY-SPLIT): §2's V1 volume/quality
// stimulus split, with the trim machinery it exclusively owns, as L3's own pass.
//
// 📐 REACH MEASURED BEFORE THE MOVE, not inferred from a green parity run. Across the 39,744-input
// cohort grid (1,728 designed refusals, 38,016 plans): **13,120 plans carry a V1 split (33.0%)**,
// **3,004 carry the RAMP-PRODUCER re-anchor (7.6%)**, 16,444 weeks are touched in all, and **256
// fire Willy's SECOND trigger** — the VO2max week — on a week distinct from the first quality week.
// So `verify:parity` IDENTICAL is genuine evidence here. Said explicitly because B4a-B4d each came
// back IDENTICAL on a change the grid could not reach, B4h's V3 was 0 of 6,210, and B4j's §5 onset
// was 0 across all three corpora.
//
// 🔑 FIVE FUNCTIONS, AND THE CLUSTER IS WHY THIS WAS THE NEXT BRICK. Every helper below has exactly
// ONE caller, inside this module: the pass calls `flattenIntroducingWeek` and
// `reanchorWeekAfterTrim`, both call `trimWeekEasyToTarget`, and only the re-anchor calls
// `smallestEasyKm`. Nothing is exported but the pass itself, and `ruleEngine.ts` imports nothing
// back. ⚠️ The first dependency count said three call sites for two of them, which is the
// DECLARATION plus a COMMENT plus the one real call — count by what CALLS, never by what grep
// matches (`DAY-ORDER-COPIES-01`'s own lesson, one level down).
//
// ⚠️ ONE DECLARED SUBSTITUTION, otherwise the bodies are byte-identical to `7d00af3d`. `type Day`
// was `ruleEngine.ts`'s own private copy of a union `@/lib/plan/days` already owns, character for
// character; this module imports the owner. That is a sliver of `DAY-ORDER-COPIES-01` and no more:
// `DAY_INDEX` is untouched and stays filed. ⚠️ This sentence used to add
// *"because it belongs to `protectCrossWeekRaceEve`"* — true when written and false one brick later:
// B4l moved that pass to `lib/engine/planner/raceEveProtection.ts` and substituted the index away,
// so `DAY_INDEX`'s three remaining callers are the race-week builder. `STRANGLER-STALE-POINTER-01`,
// third instance, in prose I wrote yesterday.
//
// ⚠️ WHAT THIS DOES NOT PROVE. The parity grid's own V1 reach is NOT measured — the 33.0% above is
// the cohort grid. Byte-identity is the load-bearing proof and it holds for every input rather than
// for 6,210; parity is corroboration.

import { GENERATION_CONFIG } from '@/lib/plan/generationConfig'
import { classifyStimulus } from '@/lib/plan/sessionRole'
import { sessionKmOrZero, dur } from '@/lib/plan/sessionDistance'
import { sumWeeklyKm } from '@/lib/engine/planner/deliveredVolume'
import { computeLongRunHrs, longRunOf } from '@/lib/engine/planner/longRunAccess'
import type { SessionFloors } from '@/lib/plan/sessionFloors'
import type { PaceGuide } from '@/lib/plan/paceBands'
import type { Day } from '@/lib/plan/days'
import type { RuleAdjustment, Session, Week } from '@/types/plan'

// V1 — simultaneous volume step + first quality intro.
// Coaching rationale: introducing a new stress (the first quality session) on
// top of a meaningful volume bump compounds adaptation load. Either hold the
// volume bump for a week or delay quality by a week. Resolution chosen here:
// hold volume constant in the bump week (option 1 from the spec) — preserves
// the build's session-mix intent and is mechanically simpler than reshuffling
// quality across weeks.
//
// Mechanics: scales EASY runs only (not the long run, not quality). The long
// run is the structural anchor for §45/§47 cascades and for the
// long-is-longest invariant; shrinking it here would break those. The
// long-run growth is governed by §45's own progression cap, not V1.
// If easy-only scaling can't reach the prior-week target, V1 partially
// reduces — better to leave the easy load slightly elevated than break the
// long-run cap chain.
export function applyV1VolumeQualityStimulusSplit(
  weeks: Week[],
  pace: PaceGuide,
  adjustments: RuleAdjustment[],
  floors: SessionFloors,
): void {
  const threshold = 1 + GENERATION_CONFIG.V1_VOLUME_QUALITY_SPLIT_THRESHOLD_PCT / 100
  const precision = GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM
  const minEasy   = floors.easy
  const minRatio  = GENERATION_CONFIG.LONG_RUN_MIN_RATIO_VS_EASY

  // TWO TRIGGER WEEKS, one rule.
  //
  //   1. The first week carrying ANY quality session (original V1, §2).
  //   2. The first week carrying a VO2MAX session — Willy's gate, a binding
  //      condition of CD-16's approval: "VO2max may enter build only under the
  //      rule that already governs the first quality session of a plan: the week
  //      that introduces it holds volume flat. Intensity and volume do not
  //      progress in the same week."
  //
  // Extended rather than duplicated, on Willy's own instruction ("that machinery
  // exists — extend it rather than inventing a parallel rule"). A second
  // near-identical flattening routine is how two rules drift apart.
  //
  // On a 12-week 10K these collapse to the same week and the gate costs nothing,
  // which is exactly why it must not be skipped: that coincidence is a property
  // of one plan shape. On a longer plan VO2max lands mid-build, where the first
  // trigger has long since passed and only this second one protects the runner.
  const firstIdxWhere = (pred: (s: Session) => boolean): number => {
    for (let i = 0; i < weeks.length; i++) {
      if (Object.values(weeks[i].sessions).some(s => s != null && pred(s))) return i
    }
    return -1
  }

  const triggerIdxs = Array.from(new Set([
    firstIdxWhere(s => s.type === 'quality'),
    firstIdxWhere(s => s.type === 'quality' && classifyStimulus(s) === 'vo2max'),
  ])).filter(i => i > 0).sort((a, b) => a - b)

  for (const triggerIdx of triggerIdxs) {
    const trimmed = flattenIntroducingWeek(
      weeks, triggerIdx, pace, adjustments, threshold, precision, minEasy, minRatio,
    )
    // RAMP-PRODUCER-01 — a trim that hands its deficit to the next week has not
    // protected the runner, it has moved the spike by seven days.
    if (trimmed) {
      reanchorWeekAfterTrim(
        weeks, triggerIdx, trimmed.trimmedToKm, pace, adjustments, precision, minEasy, minRatio,
      )
    }
  }
}

/**
 * Trim a week's EASY runs until its weekly volume is at or under `rawTargetKm`.
 * Long run and quality are never touched, and §52's long-run-share floor is
 * respected (a partial apply is preferred to breaking it).
 *
 * Extracted from `flattenIntroducingWeek` so the V1 flatten and the RAMP-PRODUCER
 * re-anchor below share ONE trimmer. Willy's instruction when V1 gained its
 * second trigger was "that machinery exists — extend it rather than inventing a
 * parallel rule", and a second near-identical flattening routine is how two
 * rules drift apart. Same argument, one level down.
 *
 * Returns the before/after weekly km, or null when nothing was changed.
 */
function trimWeekEasyToTarget(
  curr: Week,
  rawTargetKm: number,
  pace: PaceGuide,
  precision: number,
  minEasy: number,
  minRatio: number,
  /**
   * §52 — a floor on how small an individual easy run may be driven, ABOVE the
   * absolute MIN_SESSION_DISTANCE. Defaults to `minEasy` (V1's own behaviour,
   * unchanged). The re-anchor passes a higher floor: see the call site.
   */
  perSessionFloorKm: number = minEasy,
): { before: number; after: number } | null {
  // Identify the long-run session — it is excluded from scaling.
  const lr = longRunOf(curr)

  // Sum easy-only volume (excluding long run, quality, strength, rest).
  // Easy = type 'easy' AND NOT the long run.
  const easyKm = Object.entries(curr.sessions).reduce((sum, [d, s]) => {
    if (!s || s.type !== 'easy') return sum
    if (lr && d === lr.day) return sum  // long-run excluded
    return sum + sessionKmOrZero(s, pace.minPerKmEasy)
  }, 0)

  if (easyKm <= 0) return null  // no easies to scale

  // §52 guard — V1 must not shrink weekly so much that LR / weekly exceeds the
  // 60% lopsidedness cap. Compute a floor on weekly_target so the ratio
  // survives, with a precision-aligned safety margin so post-rounding
  // reconstruction (sumWeeklyKm) doesn't drop us below the floor. If
  // prev_weekly is already below this floor, V1 partial-applies (lands at
  // the floor, not at prev) — better to leave easy slightly elevated than
  // to break §52.
  // §52's floor. `?? 0` reads a duration-anchored long run as zero km, so
  // `weeklyFloorFromLR` is 0 and this floor is INERT for beginners.
  //
  // ⚠️ LEFT INERT DELIBERATELY — Coaching Board 2026-09-13, SESSION-KM-02 item (3).
  // Do not "fix" this to `sessionKmOrZero`. Measured 2026-09-12: **0 breaches
  // across 2,337 duration-anchored sessions in scope** — §9's easy ceiling and
  // the long-run cap are holding the ratio on their own, so a producer change
  // here would alter prescriptions to prevent something that does not happen.
  // The ruling was explicit: "do not add a producer change for a zero-breach
  // case." What DOES need to see these sessions is the CHECKER, and it already
  // does — `INV-PLAN-LR-MAX-WEEKLY-PCT` was moved onto `sessionKmForCheck`
  // (2026-09-12) after it was found skipping every duration-anchored session.
  // If a breach ever surfaces there, THAT is the signal to revisit this line.
  const lrKm = lr?.session.distance_km ?? 0
  const lrMaxPctOfWeekly = GENERATION_CONFIG.LONG_RUN_MAX_PCT_OF_WEEKLY / 100
  // Round the floor UP to the next km — sumWeeklyKm rounds the final total to
  // an integer, which can bring us back below the strict floor by up to 1 km.
  const weeklyFloorFromLR = lrKm > 0 ? Math.ceil(lrKm / lrMaxPctOfWeekly) + 1 : 0
  const targetWeeklyKm = Math.max(rawTargetKm, weeklyFloorFromLR)
  if (targetWeeklyKm >= curr.weekly_km) return null  // unchanged, or would grow it

  // The volume this week had BEFORE V1 trimmed it. Captured here because
  // `curr.weekly_km` is reassigned below, and the adjustment message needs the
  // value that justified the intervention, not the value after it.
  // Defect fixed 2026-08-20: the message read `curr.weekly_km` post-mutation and
  // rendered as "stepped volume up from 32 to 32 km (>5% bump)" — a claim the
  // numbers in the same sentence contradict. Claim/computation mismatch: the
  // engine did the right thing and then described it wrongly.
  const preCorrectionWeeklyKm = curr.weekly_km

  // Compute easy-target so total weekly = targetWeeklyKm.
  // weekly = quality + long + easy_total + recovery. Only easy_total moves.
  const fixedKm = (curr.weekly_km - easyKm)  // quality + long + recovery — held constant
  const easyTargetKm = Math.max(0, targetWeeklyKm - fixedKm)
  if (easyTargetKm >= easyKm) return null  // already under target

  const scale = easyTargetKm / easyKm
  // Easy ceiling per §9: easy ≤ long / minRatio. Apply both the V1 scale and
  // this ceiling. V1 should never raise easy above where the existing engine
  // already left it, only lower; so the floor is `minEasy`, the ceiling is
  // pre-existing distance × scale, and the §9-derived ceiling is layered on
  // top.
  const easyCeilingFromLR = lr?.session.distance_km != null
    ? Math.floor((lr.session.distance_km / minRatio) / precision) * precision
    : Infinity

  for (const [d, s] of Object.entries(curr.sessions) as [Day, Session | undefined][]) {
    if (!s || s.type !== 'easy') continue
    if (lr && d === lr.day) continue
    if (s.distance_km == null) continue
    const scaled = Math.max(
      Math.min(
        Math.round(s.distance_km * scale / precision) * precision,
        easyCeilingFromLR,
      ),
      Math.max(minEasy, perSessionFloorKm),
    )
    s.distance_km = scaled
    s.duration_mins = dur(scaled, pace.minPerKmEasy)
  }
  const newWeekly = sumWeeklyKm(curr.sessions, pace)
  curr.weekly_km = newWeekly
  curr.long_run_hrs = computeLongRunHrs(curr.sessions, pace)
  return { before: preCorrectionWeeklyKm, after: newWeekly }
}

function flattenIntroducingWeek(
  weeks: Week[],
  triggerIdx: number,
  pace: PaceGuide,
  adjustments: RuleAdjustment[],
  threshold: number,
  precision: number,
  minEasy: number,
  minRatio: number,
): { trimmedToKm: number } | null {
  const curr = weeks[triggerIdx]

  // MKT-PLAN-SHAPE-01 (2026-09-21) — THE REFERENCE IS THE LAST **LOADING** WEEK,
  // NOT THE WEEK BEFORE. A defect fix restoring this function's own stated
  // intent, so ADR-017-exempt from the Coaching Board (see the commit).
  //
  // V1 exists to hold volume FLAT across the week that introduces intensity:
  // "intensity and volume do not progress in the same week" (Willy, CD-16). That
  // sentence presumes the comparison week is a week the runner LOADED. Read
  // against `weeks[triggerIdx - 1]` it was not: build week 1 follows the base
  // phase's RECOVERY week on 7 of the 9 published plans, so "hold flat" meant
  // "hold at 70% of what the runner was already running" — a 38% CUT dressed as
  // a safety rule, on the exact week the plan tells the runner the hard work
  // begins.
  //
  // It then compounds, because `reanchorWeekAfterTrim` (correctly) ramps the
  // rest of the block from what was actually delivered. Measured on the nine
  // published plans, before → after:
  //
  //   half-marathon-12-week  45 28R 28 31 34 37 41  →  45 28R 41 48 49 50 51
  //   sub-45-10k-plan        45 28R 30 33 36 35R 46 →  45 28R 43 50 56 35R 46
  //
  // On the HM plan the peak phase topped out at 41 km against a BASE week of 45:
  // the plan peaked in week 3 and spent the next nine weeks getting back. That is
  // the same arithmetic D-21 records for deload bouncebacks ("the first organic
  // user's 14-week plan peaked in week 3, in the base phase"), reached by a
  // different route — and §2's own remedy for it was already written and
  // implemented one function away: `buildVolumeSequence` exempts a post-deload
  // bounceback because "returning to a volume held two weeks ago is not a spike".
  // V1 is a SECOND producer of the same rule and never learned the exemption.
  // Two writers of one fact, drifting — the fault DELOAD-OWNER-01 and
  // SESSION-KM-01 both exist to remove, here found a third time.
  //
  // ⚠️ THIS DOES NOT WEAKEN V1. Where the introducing week genuinely steps up
  // from the volume the runner has been holding, V1 fires exactly as before and
  // the re-anchor cascade still runs. What it no longer does is read a planned
  // REDUCTION as the runner's chronic load.
  let prev = weeks[triggerIdx - 1]
  for (let j = triggerIdx - 1; j >= 0; j--) {
    if (weeks[j].type !== 'deload' && weeks[j].type !== 'race') { prev = weeks[j]; break }
  }

  // Name the stimulus this week actually introduced, so the record says which
  // of the two triggers fired rather than always claiming "first quality".
  const introducesVo2 = Object.values(curr.sessions)
    .some(s => s != null && s.type === 'quality' && classifyStimulus(s) === 'vo2max')
  const isFirstQualityWeek = !weeks.slice(0, triggerIdx)
    .some(w => Object.values(w.sessions).some(s => s?.type === 'quality'))
  const introduced = isFirstQualityWeek
    ? (introducesVo2 ? 'the first quality session of the plan (VO2max)' : 'the first quality session')
    : 'the first VO2max session'
  if (curr.type === 'race' || curr.type === 'deload') return null
  if (curr.weekly_km <= prev.weekly_km * threshold) return null  // bump is small enough

  const trimmed = trimWeekEasyToTarget(curr, prev.weekly_km, pace, precision, minEasy, minRatio)
  if (!trimmed) return null
  const { before: preCorrectionWeeklyKm, after: newWeekly } = trimmed

  adjustments.push({
    rule:           'V1-volume-quality-split',
    violation:      `Week ${curr.n} introduced ${introduced} AND stepped volume up from ${prev.weekly_km} to ${preCorrectionWeeklyKm} km (>${GENERATION_CONFIG.V1_VOLUME_QUALITY_SPLIT_THRESHOLD_PCT}% bump).`,
    // GOALPACE-5K-01 (D6) — say what happened. "Held at 24 km (target 21)" claimed a hold that did not happen.
    resolution:     newWeekly <= prev.weekly_km ? `Held weekly volume at ${newWeekly} km (target ${prev.weekly_km}) by trimming easy runs; long run + quality preserved.` : `Trimmed easy runs to ${newWeekly} km against a target of ${prev.weekly_km}; the long run and quality were kept, so the week stays above target.`,
    weeks_affected: [curr.n],
  })

  return { trimmedToKm: newWeekly }
}

/** The smallest easy (non-long-run) run in a week, in km. The §52 floor the
 *  re-anchor may not trim below. Returns 0 when the week has no easy runs, which
 *  makes the floor a no-op rather than an accidental constraint. */
function smallestEasyKm(w: Week, pace: PaceGuide): number {
  const lr = longRunOf(w)
  const easies = Object.entries(w.sessions)
    .filter(([d, s]) => s && s.type === 'easy' && !(lr && d === lr.day))
    .map(([, s]) => sessionKmOrZero(s, pace.minPerKmEasy))
    .filter(km => km > 0)
  return easies.length ? Math.min(...easies) : 0
}

/**
 * RAMP-PRODUCER-01 — the week AFTER a V1 trim must ramp from what the runner
 * actually ran, not from the curve.
 *
 * V1 holds the introducing week flat (correct — intensity and volume must not
 * progress together). The next week was then built from the volume CURVE, which
 * still believed the trimmed week was at its curve value, so the trim handed its
 * whole deficit forward. On the founder's live 10K the curve read 33 -> 37 -> 40
 * (+8%, legal); the trim held week 2 at 33; the runner therefore ran 33, 33, 40,
 * a +23% delivered rise against a chronic load of 33. §94 detects this; until
 * now nothing produced a different plan.
 *
 * Bounded by §2's own cap, measured from the DELIVERED value. Trims easy runs
 * only, through the same trimmer V1 uses, so the long run (§52-exempt,
 * race-anchored) and every quality session are untouched.
 *
 * Deliberately caps ONE week, not the remaining curve. The deficit is a
 * one-week artefact of the trim; damping the whole curve would lower delivered
 * peak volume everywhere, and §79/§89 reserve peak structure to the runner's
 * inputs. The board REJECTED exactly that trade on 2026-09-06 when a healthy
 * bounceback cap flipped +50pp of plans to "constrained by inputs" for zero
 * safety benefit.
 */
function reanchorWeekAfterTrim(
  weeks: Week[],
  trimIdx: number,
  trimmedToKm: number,
  pace: PaceGuide,
  adjustments: RuleAdjustment[],
  precision: number,
  minEasy: number,
  minRatio: number,
  /**
   * §89 Am. 2 (ACHILLES-QUALITY-ONSET-01, Willy's binding amendment) — walk THROUGH a deload instead of stopping at it.
   * The deload itself is left alone; the week after it may not rise above the last loading week before it
   * (`INV-PLAN-BOUNCEBACK-BOUNDED`'s own comparison), and the cascade then resumes at §2's cap. Off for V1's own
   * re-anchor, whose reach is measured without it.
   */
  throughDeload = false,
): void {
  const capPct = GENERATION_CONFIG.MAX_WEEKLY_VOLUME_INCREASE_PCT
  let deliveredKm = trimmedToKm
  const reanchored: number[] = []
  let firstBefore = 0
  let afterDeload = false, passedDeload = false

  // CASCADE, not a single week. Capping only week N+1 moves the spike to N+2:
  // the curve keeps climbing while delivered volume restarts lower, so the gap
  // reappears one week later. Measured on the 10K golden plan, the single-week
  // variant produced exactly that. Walk forward until the curve catches up with
  // what the runner is actually running, then stop — the loop is self-limiting
  // because each capped week raises the delivered baseline by the full 10%.
  for (let i = trimIdx + 1; i < weeks.length; i++) {
    const w = weeks[i]
    // Planned DROPS. §2's rise cap has nothing to say about them, and
    // INV-PLAN-DELOAD-IS-A-REDUCTION owns the first.
    if (w.type === 'race' || w.phase === 'taper') break
    // V1's own walk reads `type` alone, as it always has; §89 Am. 2's reads a badged deload as one too, the same
    // predicate `tendonOnset.ts` and its check use.
    if (w.type === 'deload' || (throughDeload && w.badge === 'deload')) {
      // Only the NEXT deload, and only while the walk is still holding volume below the curve: a bounce over a week
      // this walk did not lower is not this rule's, and capping it would reach plans the ruling never measured.
      if (!throughDeload || passedDeload) break
      afterDeload = passedDeload = true
      continue
    }

    const allowedKm = afterDeload ? deliveredKm : deliveredKm * (1 + capPct / 100)
    afterDeload = false
    if (w.weekly_km <= allowedKm) break   // curve has caught up — nothing left to damp

    const before = w.weekly_km
    // §52 — "the constitutional answer is to surface the constraint, not to
    // silently truncate weekday runs to single-digit km". Without this floor the
    // cap did exactly that: on the 10K golden plan it drove two 11.5 km easy
    // runs to the 4 km MIN_SESSION_DISTANCE to hold a +62% rise down to +10%,
    // reproducing §52's own Case 04 (weekday runs cut to 4 km each, "a week that
    // doesn't actually train the runner").
    //
    // So no easy run may be pushed below the SMALLEST easy run of the week the
    // runner has just completed. No new numeric: the floor is the runner's own
    // most recent easy session. Where that prevents reaching the cap, the trim
    // PARTIAL-APPLIES and §94 keeps reporting the residual as a `warn` — the
    // same honest-residual treatment §52 and §90 already use.
    const floorKm = smallestEasyKm(weeks[trimIdx], pace)
    const result = trimWeekEasyToTarget(w, allowedKm, pace, precision, minEasy, minRatio, floorKm)
    if (!result) break                     // §52 floor or no easy left to trim
    if (!firstBefore) firstBefore = before
    reanchored.push(w.n)
    deliveredKm = result.after
  }

  if (!reanchored.length) return

  if (throughDeload) {
    adjustments.push({
      rule:           'tendon-onset-reanchor',
      violation:      `Week ${reanchored[0]} stepped up from the volume curve (${firstBefore} km) rather than from the ${trimmedToKm} km week ${weeks[trimIdx].n} delivered after §89 Am. 2 held its long run.`,
      resolution:     `Re-anchored week${reanchored.length > 1 ? 's' : ''} ${reanchored.join(', ')} to delivered volume (now ${deliveredKm} km), no rise past the last loading week after a deload, by trimming easy runs; long run + quality preserved.`,
      weeks_affected: reanchored,
    })
    return
  }
  adjustments.push({
    rule:           'V1-volume-quality-split-reanchor',
    violation:      `Week ${reanchored[0]} stepped up from the volume curve (${firstBefore} km) rather than from the ${trimmedToKm} km week ${weeks[trimIdx].n} actually delivered after its quality-split trim, a +${Math.round((firstBefore - trimmedToKm) / trimmedToKm * 100)}% delivered rise.`,
    resolution:     `Re-anchored week${reanchored.length > 1 ? 's' : ''} ${reanchored.join(', ')} to §2's ${capPct}% cap measured from delivered volume (now ${deliveredKm} km) by trimming easy runs; long run + quality preserved.`,
    weeks_affected: reanchored,
  })
}

/**
 * §89 Am. 2 (ACHILLES-QUALITY-ONSET-01) — the weeks after a tendon history's quality onset week ramp from what it
 * DELIVERED, through the next deload (Willy's binding amendment). Same trimmer and floors as V1's re-anchor. The
 * caller passes only a non-peak onset week: a peak onset is §47's, and the hold leaves it alone.
 */
export function reanchorAfterTendonOnset(
  weeks: Week[],
  onsetWeekN: number,
  pace: PaceGuide,
  adjustments: RuleAdjustment[],
  floors: SessionFloors,
): void {
  const precision = GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM
  const minRatio = GENERATION_CONFIG.LONG_RUN_MIN_RATIO_VS_EASY
  const i = weeks.findIndex(w => w.n === onsetWeekN)
  if (i < 0) return
  const isDeload = (w: Week) => w.type === 'deload' || w.badge === 'deload'
  // A held week can itself be the bounce after a deload. Its easy runs are held at the last loading week's, so it
  // can land a kilometre over that week (measured: 32 achilles plans, every one +1 km). It is bounded to the
  // pre-deload week by trimming easy runs at most one rounding step below that week's smallest, the tolerance
  // §89 Am. 2's own check allows; where that cannot reach, the residual is the bounceback warn's to declare.
  const pre = i >= 2 && isDeload(weeks[i - 1]) && !isDeload(weeks[i - 2]) ? weeks[i - 2] : null
  if (pre && weeks[i].weekly_km > pre.weekly_km) {
    const before = weeks[i].weekly_km
    const r = trimWeekEasyToTarget(weeks[i], pre.weekly_km, pace, precision, floors.easy, minRatio,
      smallestEasyKm(pre, pace) - precision)
    if (r) adjustments.push({
      rule:           'tendon-onset-bounce-bound',
      violation:      `Week ${onsetWeekN} held its long run for the first quality week (§89 Am. 2) and came back from the deload at ${before} km, above the ${pre.weekly_km} km week ${pre.n} before it.`,
      resolution:     `Trimmed its easy runs to ${r.after} km; long run and quality unchanged.`,
      weeks_affected: [onsetWeekN],
    })
  }
  reanchorWeekAfterTrim(weeks, i, weeks[i].weekly_km, pace, adjustments, precision, floors.easy, minRatio, true)
}

/**
 * §89 Am. 2 — after the comeback week's long run is cut, the weeks after it ramp from what it now delivers, at §2's
 * cap (V1's own cascade: stops at the next deload). Without it the next week rises from the uncut volume.
 */
export function reanchorAfterTendonCut(
  weeks: Week[], cutWeekN: number, pace: PaceGuide, adjustments: RuleAdjustment[], floors: SessionFloors,
): void {
  const i = weeks.findIndex(w => w.n === cutWeekN)
  if (i < 0) return
  reanchorWeekAfterTrim(weeks, i, weeks[i].weekly_km, pace, adjustments,
    GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM, floors.easy, GENERATION_CONFIG.LONG_RUN_MIN_RATIO_VS_EASY)
}
