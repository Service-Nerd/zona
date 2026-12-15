import { isHardEffort, isLongRun } from './sessionRole'
import { sessionFloorsFor } from './sessionFloors'
import { normaliseDays } from './days'
import type { Week, Session } from '@/types/plan'
import { GENERATION_CONFIG } from './generationConfig'
import { sessionKmSelfPaced } from './sessionDistance'
import type { Violation } from './invariants'
import type { Plan, GeneratorInput } from '@/types/plan'
import { stagedRaceOf, stagedDisplay, probeCheckpointInput, raceBlockVerdict, longestSessionKm } from './stagedRacePlan'
import { baseBuildRatioApplies, baseBuildRatioOf } from './baseVolume'
import { prepBlockWeeks } from './inputs'
import { walkRunStartPrescribed, walkRunStartApplies } from './walkRunStart'
import { effectiveStartKm } from './startVolume'
import { weekdayBudgetFor } from './weekdayOverrunNote'

/** ONRAMP-INJURY-CLIMB-01 — was this ramp built under §116 Am. 16's injury rules? Read from the producer's stamp
 *  (`generateBaseBuildPlan` writes `meta.onramp_profile`). Unstamped plans predate it and were built on the
 *  standard curve, so they read `false`: new plans only. */
export function volumeCappedRampOf(plan: Plan): boolean {
  return (plan.meta as unknown as Record<string, unknown> | undefined)?.onramp_profile === 'volume_capped_injury'
}

/**
 * §116 — the base-build on-ramp's own validator.
 *
 * ⚠️ A SEPARATE VALIDATOR, NOT AN EXEMPTION, and the precedent is
 * `validateMaintenanceBlock`. A base-build plan has no race week, no taper, no
 * quality and no peak, so running it through `validatePlan` would fire a long
 * tail of rules describing a race block it is not. `invariants.ts:820-825`
 * records that the foundation block has broken server-side invariants THREE
 * times by sharing a surface it did not fit; this is the fourth block class and
 * it deliberately does not repeat that.
 *
 * Four checks, one per binding board amendment that is mechanically checkable.
 */
/**
 * §14 Am. / §84 Am.1 — INV-PLAN-ZONE-LABEL-HAS-PRESCRIPTION, on a base-build plan.
 *
 * 🔴 WHY IT LIVES HERE NOW (`ADR027-B3-STRICT-01` / sitting E1, Coaching Board 2026-11-22).
 * It was written inside `validatePlan` gated on `plan_kind === 'base_build'` — and
 * `validateSavedPlan` dispatches a base-build plan to `validateBaseBuildBlock`, never to
 * `validatePlan`. So the branch was unreachable for every plan production has ever saved: the
 * only check guarding §84 Am.1's *"the zone is a LABEL about the prescription"* on the one plan
 * kind measured to breach it (51/51 and 30/30 sessions carrying `zone` with ZERO `hr_target`)
 * could never run. The board: *"make it live where its population is: the base-build route."*
 *
 * ⚠️ ONE OWNER, CALLED FROM THE DISPATCHER, NOT COPIED INTO IT. `validateBaseBuildBlock` takes
 * `weeks`, not the plan, so it cannot see `meta.hr_derived_max` — and that field is the whole
 * escape hatch. Widening that signature would make every caller pass a plan it does not have;
 * composing a second validator in `baseBuildErrors`, which already holds the plan and already
 * composes two, is the smaller change.
 *
 * ⚠️ THE ESCAPE HATCH IS DERIVABILITY, NOT ABSENCE OF DATA, and that is carried over verbatim
 * from the original: `buildHRZonesWithFallback` falls back to Tanaka, so a runner who supplied
 * nothing still gets a ceiling with a §50 note. The only genuine exemption is a plan where
 * nothing could be derived at all — no `hr_derived_max` — because then there is no number to
 * give. 📐 0 false positives on both live base-build plans at the time of the ruling (M11).
 *
 * ⚠️ STILL SCOPED TO `base_build`. Race plans sit at ~86% `hr_target` coverage, so a plan-wide
 * rule would fire on the ~9 easy sessions per plan that legitimately carry none, and nobody has
 * established why those nine are exempt. Widening it would be inventing an exemption to make a
 * check pass. That remains `ZONE-LABEL-RACE-SCOPE-01`, untouched by E1.
 */
export function validateBaseBuildZoneLabels(plan: Plan): Violation[] {
  const m = plan.meta as unknown as Record<string, unknown>
  if (m.plan_kind !== 'base_build') return []
  const derivedMax = m.hr_derived_max
  if (derivedMax == null) return []
  const out: Violation[] = []
  for (const w of plan.weeks ?? []) {
    for (const [day, sn] of Object.entries(w.sessions ?? {})) {
      if (!sn?.zone || sn.hr_target) continue
      out.push({
        code: 'INV-PLAN-ZONE-LABEL-HAS-PRESCRIPTION',
        principle_ref: 'CoachingPrinciples §14 Am., §84 Am.1',
        severity: 'error',
        week: w.n, day,
        message: `Week ${w.n} ${day} shows the runner "${sn.zone}" with no hr_target behind it. §84 Am.1 — the zone is a LABEL about the prescription, and this plan can derive one (hr_derived_max ${String(derivedMax)}).`,
        actual: `zone "${sn.zone}", hr_target absent`,
        expected: 'an hr_target the zone label describes',
      })
    }
  }
  return out
}

export function validateBaseBuildBlock(weeks: Week[], startKm: number,
  /** ONRAMP-SPACING-01 (R1, R2): `spaced` is the producer's stamp that the plan was built under those rules, so the two
   *  live plans built before them are not refused on save (new plans only). `blocked` is the runner's blocked days. */
  /** ONRAMP-INJURY-CLIMB-01: `volumeCappedInjury` is REQUIRED (no default) and is read from the plan's own
   *  `meta.onramp_profile` stamp (`volumeCappedRampOf`), so a validator cannot hold an injury ramp to the healthy
   *  rules, or the reverse, by forgetting it. */
  /** BASEBUILD-NO-LONG-RUN-01 — `longRun` is set from the producer's `meta.onramp_long_run` stamp (new plans only) and
   *  carries the two runner facts §116 Am. 13 reads: the long floor's anchor and the runner's run count. */
  opts: { spaced?: boolean; blocked?: readonly string[]; volumeCappedInjury: boolean
    longRun?: { longestRecentRunKm: number | null | undefined; daysAvailable: number | undefined }
    /** BASEBUILD-DURATION-01 — the runner's stated weekday limits (§116 Am. 14's budget-held test), and `placed`, the
     *  producer's `meta.onramp_placed` stamp (new plans only) that holds the plan to the delivered-matches and share rules.
     *  `priced` is §116 Am. 15's `meta.onramp_priced` stamp (new plans only): every run carries its minutes. */
    budget?: { day_budgets?: GeneratorInput['day_budgets']; max_weekday_mins?: number | null }
    placed?: boolean; priced?: boolean }): Violation[] {
  const v: Violation[] = []
  const ramp = weeks.filter(w => w.phase === 'base_build')
  if (ramp.length === 0) return v

  const isDeload = (w: Week) => w.type === 'deload' || w.badge === 'deload'
  const runsOf = (w: Week) =>
    (Object.values(w.sessions ?? {}) as (Session | undefined)[])
      .filter((s): s is Session => !!s && s.type !== 'rest' && s.type !== 'cross-train')

  // ── Amendment 6 (Seiler) — all easy, no quality ────────────────────────────
    for (const w of ramp) {
    for (const s of runsOf(w)) {
      if (isHardEffort(s) || s.type === 'race') {
        v.push({
          code: 'INV-PLAN-ONRAMP-ALL-EASY',
          principle_ref: 'CoachingPrinciples §116',
          severity: 'error',
          week: w.n,
          message: `Base-build week W${w.n} prescribes a ${s.type} session. The on-ramp is all easy (§116 amendment 6, Seiler) — this runner is building tissue tolerance, not fitness they can already express.`,
          actual: s.type,
          expected: 'easy / recovery / rest only',
        })
      }
    }
  }

  // ── Amendment 1 (Willy) — the curve climbs ─────────────────────────────────
  //
  // ⚠️ §57's invariant checks a CEILING and a flat block never breaches a
  // ceiling, which is exactly how §111's named remedy stayed impossible for a
  // year. The failure mode of a ramp is the inverse, so this is the inverse bound.
  //
  // §116 Am. 16 (ONRAMP-INJURY-CLIMB-01): for a §12-capped ramp, the first build week after a deload returns to
  // the pre-deload week by rule (§2 Am. 3), so it may EQUAL it. Only that week; every other pair still climbs.
  const km = (w: Week | undefined) => w?.weekly_km ?? 0
  const followsDeload = (w: Week) => { const j = ramp.indexOf(w); return j > 0 && isDeload(ramp[j - 1]) }
  const build = ramp.filter(w => !isDeload(w))
  // §116 Am. 14 — a week the runner's own weekday limit holds is lawful at or below the last: every easy run on a capped
  // weekday sits within one rounding step (DISTANCE_ROUNDING_PRECISION_KM) of its stated minutes at the run's own pace,
  // taken at the slow end of whole-minute rounding, and at least one does. Recomputed from the sessions, never a stamp.
  const budgetHeld = (w: Week): boolean => {
    if (!opts.budget) return false
    let atLimit = 0
    for (const [day, s] of Object.entries(w.sessions ?? {}) as [string, Session | undefined][]) {
      if (!s || s.type !== 'easy' || isLongRun(s) || !['mon', 'tue', 'wed', 'thu', 'fri'].includes(day)) continue
      const cap = weekdayBudgetFor(opts.budget, day)?.cap
      if (cap == null) continue
      const km = s.distance_km, mins = s.duration_mins
      if (!km || !mins) return false
      if ((km + GENERATION_CONFIG.DISTANCE_ROUNDING_PRECISION_KM) * ((mins + 0.5) / km) <= cap + 1e-9) return false
      atLimit++
    }
    return atLimit > 0
  }
  for (let i = 1; i < build.length; i++) {
    const prev = build[i - 1], curr = build[i]
    if (budgetHeld(curr)) continue
    const mayEqual = opts.volumeCappedInjury && followsDeload(curr)
    if (mayEqual ? km(curr) < km(prev) : km(curr) <= km(prev)) {
      v.push({
        code: 'INV-PLAN-ONRAMP-CURVE-CLIMBS',
        principle_ref: 'CoachingPrinciples §116',
        severity: 'error',
        week: curr.n,
        message: `Base-build W${curr.n} (${curr.weekly_km}km) does not build on W${prev.n} (${prev.weekly_km}km). A ramp that does not climb is §57's flat block wearing §116's label.`,
        actual: `${curr.weekly_km}km`,
        expected: `${mayEqual ? ">=" : ">"} ${prev.weekly_km}km`,
      })
    }
  }

  // ── Amendment 14 — the week states what it placed, and §52 holds in the placed week ──
  if (opts.placed) {
    const tol = GENERATION_CONFIG.ONRAMP_DELIVERED_DRIFT_TOLERANCE_PCT / 100
    const cap = GENERATION_CONFIG.LONG_RUN_MAX_PCT_OF_WEEKLY / 100
    for (const w of ramp) {
      const runs = runsOf(w).filter(s => s.type !== 'strength')
      const kms = runs.map(s => sessionKmSelfPaced(s))
      const stored = w.weekly_km ?? 0
      if (runs.length && stored > 0 && kms.every(k => k != null)) {
        const placed = kms.reduce((a: number, k) => a + (k ?? 0), 0)
        if (Math.abs(stored - placed) > Math.max(stored * tol, 0.1 * runs.length) + 1e-9) v.push({
          code: 'INV-PLAN-ONRAMP-DELIVERED-MATCHES', principle_ref: 'CoachingPrinciples §116 Amendment 14', severity: 'error', week: w.n,
          message: `Base-build W${w.n} states ${stored}km but its runs place ${placed.toFixed(1)}km. The week must state what the runner is given.`,
          actual: `${placed.toFixed(1)}km placed`, expected: `${stored}km within ${GENERATION_CONFIG.ONRAMP_DELIVERED_DRIFT_TOLERANCE_PCT}%`,
        })
      }
      // §116 Am. 15: every run carries its minutes (the level table prices a runner with no benchmark).
      if (opts.priced && runs.some(s => !(typeof s.duration_mins === 'number' && s.duration_mins > 0))) v.push({
        code: 'INV-PLAN-ONRAMP-PRICED', principle_ref: 'CoachingPrinciples §116 Amendment 15', severity: 'error', week: w.n,
        message: `Base-build W${w.n} has a run with no minutes, so the runner's weekday limit cannot bind.`,
        actual: 'a run without duration_mins', expected: 'every run priced',
      })
      const all = kms.map(k => k ?? 0), total = all.reduce((a, k) => a + k, 0)
      if (all.length >= 2 && total > 0 && Math.max(...all) / total > cap + 0.005) v.push({
        code: 'INV-PLAN-ONRAMP-LR-SHARE', principle_ref: 'CoachingPrinciples §116 Amendment 14 (§52)', severity: 'error', week: w.n,
        message: `Base-build W${w.n} puts ${Math.round(100 * Math.max(...all) / total)}% of the week in one run. §52 holds in the week the runner is given.`,
        actual: `${Math.max(...all).toFixed(1)} of ${total.toFixed(1)}km`, expected: `<= ${GENERATION_CONFIG.LONG_RUN_MAX_PCT_OF_WEEKLY}%`,
      })
    }
  }

  // ── Amendment 7 — the handover must not be a dip ───────────────────────────
  const last = ramp[ramp.length - 1]
  if (isDeload(last)) {
    v.push({
      code: 'INV-PLAN-ONRAMP-CURVE-CLIMBS',
      principle_ref: 'CoachingPrinciples §116',
      severity: 'error',
      week: last.n,
      message: `Base-build ends on a DELOAD week (W${last.n}). §111 re-gates on the volume the runner hands over at, so the last week must sit on the build line.`,
      actual: 'deload',
      expected: 'a build week',
    })
  }

  // ── §116 Am. 16 (ONRAMP-INJURY-CLIMB-01) — a §12-capped ramp climbs at §2's injury rate ─────────────────
  //
  // Read from the plan's DELIVERED `weekly_km`, never from `onRampCurve`, so a producer that stopped calling the
  // shared ceiling owner is still caught. Before the fix the ramp read no injury history: 425 of 425 knee/shin
  // grid ramps had an ordinary week above +5.5% and the worst bounceback was +21.4% over its pre-deload week.
  if (opts.volumeCappedInjury) {
    const capPct = GENERATION_CONFIG.INJURY_WEEKLY_INCREASE_CAP_PCT
    // One `floor1dp` step: the ramp's low-volume floor (a 5% rise at 2 km floors to nothing). A unit, not a number.
    const ROUNDING_STEP_KM = 0.1
    // Arm 3 (error): no ordinary week above prev × (1 + cap) + one step; no bounceback above its pre-deload week.
    for (let j = 1; j < ramp.length; j++) {
      const w = ramp[j], prev = ramp[j - 1]
      if (isDeload(w)) continue
      const bounce = isDeload(prev) && j >= 2
      const limit = bounce ? km(ramp[j - 2]) : km(prev) * (1 + capPct / 100) + ROUNDING_STEP_KM
      if (km(w) > limit + 1e-9) {
        v.push({
          code: 'INV-PLAN-ONRAMP-CURVE-CLIMBS',
          principle_ref: 'CoachingPrinciples §116 Am. 16 (§2, §2 Am. 3)',
          severity: 'error',
          week: w.n,
          message: bounce
            ? `Base-build W${w.n} (${km(w)}km) returns from a deload ABOVE its pre-deload week W${ramp[j - 2].n} (${km(ramp[j - 2])}km). A knee/shin ramp returns to the load it carried, and no higher (§2 Am. 3).`
            : `Base-build W${w.n} (${km(w)}km) rises more than §2's ${capPct}% injury cap over W${prev.n} (${km(prev)}km).`,
          actual: `${km(w)}km`,
          expected: `<= ${bounce ? km(ramp[j - 2]) : (km(prev) * (1 + capPct / 100) + ROUNDING_STEP_KM).toFixed(2)}km`,
        })
      }
    }
    // Arm 4: STUCK IS NOT (§2 Am. 3's condition). Each pre-deload week sits strictly above the previous one, which
    // is what §2 Am. 1's capped bounceback (×1.05³ × 0.85 = 0.984 per cycle) fails.
    const preDeloads = ramp.filter((w, j) => j + 1 < ramp.length && isDeload(ramp[j + 1]) && !isDeload(w))
    for (let j = 1; j < preDeloads.length; j++) {
      // §116 Am. 14: a pre-deload week the runner's weekday limit holds is exempt, as a held build week is above.
      if (!budgetHeld(preDeloads[j]) && km(preDeloads[j]) <= km(preDeloads[j - 1])) {
        v.push({
          code: 'INV-PLAN-ONRAMP-CURVE-CLIMBS',
          principle_ref: 'CoachingPrinciples §116 Am. 16 (§2 Am. 3)',
          severity: 'error',
          week: preDeloads[j].n,
          message: `Base-build W${preDeloads[j].n} (${km(preDeloads[j])}km), the week before a deload, is not above the previous cycle's W${preDeloads[j - 1].n} (${km(preDeloads[j - 1])}km). A ramp that does not gain across a cycle is stuck, and stuck is not slow.`,
          actual: `${km(preDeloads[j])}km`,
          expected: `> ${km(preDeloads[j - 1])}km`,
        })
      }
    }
  }

  // ── Amendment 2 (Willy) — THE PER-RUN STEP IS THE LOAD EVENT ───────────────
  //
  // His words at the sitting: *"at 8 km/wk over 4 days that is 2 km a run, at
  // 18 it is 4.5; the per-run doubling is the load event"* — not the weekly
  // total. A week can climb 10% and still double a single run if the run count
  // falls, and the weekly cap cannot see that.
  //
  // ⚠️ THIS WAS A BOARD AMENDMENT WITH NO IMPLEMENTATION until the first ramp
  // plan was generated end to end and someone looked at the weeks. Ratified,
  // documented, and unchecked is the decorative-config failure wearing a
  // board ruling.
  //
  // Measured against the LONGEST run in each week, because that is the session
  // whose per-run step actually binds. Deload weeks are exempt on the same
  // basis every other ramp check exempts them.
  // 🔴 A RATIO, NOT AN ABSOLUTE, BECAUSE THE ABSOLUTE WAS UNSATISFIABLE (§116 Amendment 12,
  // Coaching Board 2026-11-15). This read `WEEK1_PER_RUN_STEP_MAX_KM`, which §2 Amendment 2
  // ratifies as a WEEK-1 screen, as a per-week cap for the whole block — and §2's ramp is 10%, so
  // `1.5 / 0.10 = 15`: above a 15 km run a compliant plan breaches it every week, by arithmetic.
  // §45's `LONG_RUN_PROGRESSION_CAP_PCT` is this board's own cap on a single run's week-on-week
  // growth and is what Willy's amendment describes — *the per-run DOUBLING is the load event*.
  // ⚠️ §45's companion `LONG_RUN_PROGRESSION_CAP_ABS_KM` (5 km) is NOT a greater-of floor here: at
  // this cohort's volumes 2 km → 7 km is +250% and inside it. Gated as a case.
  // ⚠️ §2 Am. 2 is untouched, so Hutchinson's freeze on that predicate is not engaged.
  // Numbers, the residual this was masking, and the two reverted fixes: §116 Amendment 12.
  const stepPct = GENERATION_CONFIG.LONG_RUN_PROGRESSION_CAP_PCT
  const longestOf = (w: Week) =>
    Math.max(0, ...runsOf(w).map(s => sessionKmSelfPaced(s) ?? 0))
  let prevLongest: number | null = null
  for (let i = 0; i < ramp.length; i++) {
    const w = ramp[i]
    const longest = longestOf(w)
    if (i > 0 && !isDeload(w) && !isDeload(ramp[i - 1]) && prevLongest != null && prevLongest > 0) {
      const pct = 100 * (longest - prevLongest) / prevLongest
      if (pct > stepPct + 0.5) {
        v.push({
          code: 'INV-PLAN-ONRAMP-PER-RUN-STEP',
          principle_ref: 'CoachingPrinciples §116 Am. 12 (§45, §2 Am. 2)',
          severity: 'error',
          week: w.n,
          message: `Base-build W${w.n}'s longest run steps ${prevLongest.toFixed(1)}km → ${longest.toFixed(1)}km (+${pct.toFixed(0)}%). §116 amendment 2 (Willy): the per-run DOUBLING is the load event, not the weekly total — capped at §45's ${stepPct}%.`,
          actual: `+${pct.toFixed(0)}%`,
          expected: `≤ +${stepPct}%`,
        })
      }
    }
    prevLongest = longest
  }


  // ── §116 Am. 13 (BASEBUILD-NO-LONG-RUN-01) — THE LONG RUN GOVERNS THE WEEK ──────────────────────
  // (a) a non-deload week of two or more runs whose largest reaches the long floor carries exactly one long run, unless
  // the climb guard forbids one (a long run inside its step and share, with the easy runs held under it, would leave the
  // week below the last build week, §116 Am. 1); (b) it is at least §9's ratio to every other run; (c) between weeks it
  // steps by no more than §45's ratio or BASE_BUILD_LONG_RUN_STEP_MAX_KM, whichever is tighter. All to 0.1 km.
  if (opts.longRun) {
    const ratio = GENERATION_CONFIG.LONG_RUN_MIN_RATIO_VS_EASY
    const longFloor = sessionFloorsFor(opts.longRun.longestRecentRunKm).long
    const nRuns = Math.min(opts.longRun.daysAvailable ?? 4, 7 - normaliseDays([...(opts.blocked ?? [])]).size,
      GENERATION_CONFIG.MAX_TRAINING_DAYS_PER_WEEK)
    const pct = Math.min(GENERATION_CONFIG.LONG_RUN_MAX_PCT_OF_WEEKLY,
      Math.max(GENERATION_CONFIG.FOUNDATION_LONG_RUN_MAX_PCT, nRuns >= 2 ? 100 * ratio / (ratio + nRuns - 1) : 100))
    const step = (prev: number) => Math.min(prev * (1 + GENERATION_CONFIG.LONG_RUN_PROGRESSION_CAP_PCT / 100),
      prev + GENERATION_CONFIG.BASE_BUILD_LONG_RUN_STEP_MAX_KM)
    const fl1 = (n: number) => Math.floor(n * 10 + 1e-9) / 10
    let prevLongest: number | null = null, lastBuild: number | null = null
    for (const w of ramp) {
      const rs = runsOf(w), kms = rs.map(s => sessionKmSelfPaced(s) ?? 0)
      const longs = rs.filter(s => isLongRun(s))
      const lr = longs.length === 1 ? longs[0] : null
      const lrKm = lr ? sessionKmSelfPaced(lr) ?? 0 : null
      const push = (message: string, actual: string, expected: string) => v.push({
        code: 'INV-PLAN-ONRAMP-LONG-RUN', principle_ref: 'CoachingPrinciples §116 Am. 13', severity: 'error', week: w.n,
        message, actual, expected })
      if (!isDeload(w) && rs.length >= 2 && Math.max(0, ...kms) >= longFloor - 1e-9) {
        const cand = fl1(Math.min(prevLongest == null ? Infinity : step(prevLongest), w.weekly_km * pct / 100))
        // §116 Am. 16: a §12-capped ramp never holds a week below its own curve, so its guard is the week itself.
        const guardKm = opts.volumeCappedInjury ? w.weekly_km : lastBuild
        const forbids = cand < longFloor - 1e-9
          || (guardKm != null && cand + fl1(cand / ratio) * (rs.length - 1) <= guardKm + 0.05)
        // §116 Am. 14: a week the runner's weekday limit holds may carry equal runs (mirrors the gate).
        if (longs.length !== 1 && !(longs.length === 0 && (forbids || budgetHeld(w)))) {
          push(`Base-build W${w.n} has ${longs.length} long runs in a ${rs.length}-run week. §116 Am. 13: the ramp has one long run, and it bounds the week.`,
            `${longs.length} long runs`, '1')
        } else if (lrKm != null) {
          const over = rs.filter(s => s !== lr).map(s => sessionKmSelfPaced(s) ?? 0).find(k => lrKm < ratio * k - 0.1 - 1e-9)
          if (over != null) push(`Base-build W${w.n}'s long run (${lrKm.toFixed(1)}km) is under §9's ${ratio}× an easy run of ${over.toFixed(1)}km.`,
            `${lrKm.toFixed(1)}km`, `>= ${(ratio * over).toFixed(1)}km`)
          // From the previous week's LONGEST run of any kind, as the producer bounds it.
          if (prevLongest != null && lrKm > step(prevLongest) + 0.1 + 1e-9) {
            push(`Base-build W${w.n}'s long run steps ${prevLongest.toFixed(1)}km → ${lrKm.toFixed(1)}km, past §116 Am. 13's bound.`,
              `${lrKm.toFixed(1)}km`, `<= ${step(prevLongest).toFixed(1)}km`)
          }
        }
      }
      if (kms.length && Math.max(...kms) > 0) prevLongest = Math.max(...kms)
      if (!isDeload(w)) lastBuild = w.weekly_km
    }
  }

  if (opts.spaced) {
    // ── R2 (Willy): a DELOAD never holds the block's longest run ─────────────
    let prevBuildLongest: number | null = null
    for (const w of ramp) {
      const longest = longestOf(w)
      if (isDeload(w) && prevBuildLongest != null && longest > prevBuildLongest + 0.05) {
        v.push({
          code: 'INV-PLAN-ONRAMP-PER-RUN-STEP', principle_ref: 'CoachingPrinciples §116 Am. 2 (R2)', severity: 'error', week: w.n,
          message: `Base-build deload W${w.n}'s longest run (${longest.toFixed(1)}km) is longer than the build week before it (${prevBuildLongest.toFixed(1)}km). A deload that holds the block's longest run is not a deload.`,
          actual: `${longest.toFixed(1)}km`, expected: `<= ${prevBuildLongest.toFixed(1)}km`,
        })
      }
      if (!isDeload(w)) prevBuildLongest = longest
    }
    // ── R1 (Sims, Willy): never on consecutive days where the open days allow ──
    // Read against the fewest consecutive pairs ANY placement of that many runs on the runner's open days could have,
    // computed here and never by the producer's `spreadDays`, so a producer that stopped spreading is still caught.
    const idx = (d: string) => ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].indexOf(d)
    const blocked = new Set((opts.blocked ?? []).map(d => String(d).slice(0, 3).toLowerCase()))
    const open = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].filter(d => !blocked.has(d))
    const pairs = (days: string[]) => {
      let n = 0
      for (let a = 0; a < days.length; a++) for (let b = a + 1; b < days.length; b++) { const g = Math.abs(idx(days[a]) - idx(days[b])); if (g === 1 || g === 6) n++ }
      return n
    }
    const fewest = (k: number) => {
      let best = Infinity
      const go = (from: number, chosen: string[]) => {
        if (chosen.length === k) { best = Math.min(best, pairs(chosen)); return }
        for (let a = from; a < open.length; a++) go(a + 1, [...chosen, open[a]])
      }
      go(0, [])
      return best
    }
    for (const w of ramp) {
      const days = Object.entries(w.sessions ?? {})
        .filter(([, s]) => s && s.type !== 'rest' && s.type !== 'cross-train').map(([d]) => d)
      const have = pairs(days), can = fewest(days.length)
      if (Number.isFinite(can) && have > can) {
        v.push({
          code: 'INV-PLAN-ONRAMP-SPACED', principle_ref: 'CoachingPrinciples §116 (R1)', severity: 'error', week: w.n,
          message: `Base-build W${w.n} puts runs on consecutive days (${days.join(', ')}) when the runner's open days allow ${can} such pair${can === 1 ? '' : 's'}.`,
          actual: `${have} consecutive pairs`, expected: `<= ${can}`,
        })
      }
    }
  }

  // ── §118 amendment 2 — THE TOTAL BUILD IS BOUNDED ────────────────────────
  //
  // 🔴 §2 CHECKS WEEK-ON-WEEK AND CANNOT SEE THE ENDPOINT. Sixteen weeks of a
  // lawful 10% under §3's deloads compounds to a **4.17x total build**, above
  // §111's `MAX_BASE_BUILD_RATIO` of 4.0 — every week legal, the sum not.
  //
  // ⚠️ THE RATIO IS A PROPERTY OF THE CURVE, NOT THE RUNNER: 2→8.3, 3→12.5,
  // 5→20.8 and 7→29.2 are all ~4.17x. Reported as "a 7 km/week runner ends at
  // 4.2x", it would have sent someone hunting for a per-runner cap.
  //
  // ⚠️ §111's 4.0 is REUSED, not re-chosen. Willy: *"I will not have two
  // total-build ceilings in one constitution differing by 0.17 because one of
  // them was measured off a 16-week curve."*
  //
  // ⚠️ This is the CHECKER, and `GET_RUNNING_MAX_WEEKS = 15` is the producer's
  // side. They are deliberately independent: the week count is one way to stay
  // inside the ratio, and a future change to the ramp rate or deload cadence
  // would breach it at 15 weeks without anyone touching this file.
  if (startKm > 0 && ramp.length > 0) {
    const endKm = ramp[ramp.length - 1].weekly_km ?? 0
    const ratio = endKm / startKm
    const cap = GENERATION_CONFIG.MAX_BASE_BUILD_RATIO
    if (ratio > cap + 0.01) {
      v.push({
        code: 'INV-PLAN-GET-RUNNING-BUILD-RATIO',
        principle_ref: 'CoachingPrinciples §118, §111',
        severity: 'error',
        week: ramp[ramp.length - 1].n,
        message: `Base-build block ends at ${endKm.toFixed(1)}km from a ${startKm.toFixed(1)}km start — a ${ratio.toFixed(2)}x total build, above §111's ${cap}x ceiling. Every week is §2-compliant; the SUM is not, and §2 cannot see the endpoint.`,
        actual: `${ratio.toFixed(2)}x`,
        expected: `<= ${cap}x`,
      })
    }
  }

  return v
}

/**
 * `INV-PLAN-STAGED-NO-RACE-BLOCK` — NO-RUNNER-TURNED-AWAY-01 (§116 Am. 9). The mechanical line from the vetoed
 * `S111-FOUNDATION-CREDIT-01`: a staged race plan carries the race it is for and **no week of it**. Every week is base
 * building, the plan ends at its checkpoint, and the race block it leaves has at least §44's block weeks (Q1).
 *
 * ⚠️ Reads the plan, not the producer's placement function, so a producer that skipped the rule is still caught.
 */
export function validateStagedRace(plan: Plan): Violation[] {
  const staged = stagedRaceOf(plan)
  // 🔴 NOT `return []` SINCE `GETRUNNING-WALKRUN-FLOOR-01` (2026-11-12). This function is the plan-level arm
  // every caller pairs with `validateBaseBuildBlock`, and it was ALSO the only route to `validateWalkRunStart`
  // — so a base-build plan with no `staged_race`, which is every plan §118's producer makes, was outside the
  // walk-run gate's population entirely. The limit was written down in `validateWalkRunStart`'s own header and
  // measured there (`cw 2 / lr 0` given continuous running); writing a limit down is not guarding it.
  // **2,304 of 2,394 blocks, every one from `generateGetRunningPlan`.** The staged arms below still need
  // `staged`; the walk-run arm never did.
  if (!staged) return validateWalkRunStart(plan)
  const v: Violation[] = []
  const push = (week: number, message: string, actual: string, expected: string) => v.push({
    code: 'INV-PLAN-STAGED-NO-RACE-BLOCK', principle_ref: 'CoachingPrinciples §116 Am. 9', severity: 'error',
    week, message, actual, expected,
  })
  for (const w of plan.weeks ?? []) {
    if (w.phase !== 'base_build' && w.phase !== 'walk_run_start') {
      push(w.n, `Staged plan week W${w.n} is phase "${w.phase}". A staged plan holds base building only; the race block is built after the checkpoint passes on observed volume.`, String(w.phase), 'base_build')
    }
  }
  const len = plan.weeks?.length ?? 0
  if (len !== staged.checkpoint_week) {
    push(staged.checkpoint_week, `Staged plan has ${len} weeks but its checkpoint is week ${staged.checkpoint_week}. The plan must end at the checkpoint.`, `${len} weeks`, `${staged.checkpoint_week} weeks`)
  }
  const input = (plan.meta as unknown as { generator_input?: GeneratorInput }).generator_input
  // L4 (2026-10-25): a walk-run start is never shortened, so a plan that is ONLY the walk-run start may leave less than
  // the block; its checkpoint then offers what builds. Any plan with a running ramp keeps the block.
  const hasRamp = (plan.weeks ?? []).some(w => w.phase === 'base_build')
  if (input && hasRamp && staged.race_weeks < prepBlockWeeks(input)) {
    push(staged.checkpoint_week, `Staged plan leaves ${staged.race_weeks} weeks for the race block, under §44's block of ${prepBlockWeeks(input)}.`, `${staged.race_weeks}`, `>= ${prepBlockWeeks(input)}`)
  }
  return [...v, ...validateStagedDoorRatio(plan), ...validateWalkRunStart(plan)]
}

/**
 * `INV-PLAN-STAGED-DOOR-RATIO` — §116 Amendment 11 (Coaching Board 2026-11-06, `STAGED-HM-DOOR-01`).
 *
 * **Where §111 does not govern the race, the checkpoint door must still land the race block inside §111's ratio.**
 * 🔴 Why it needs a mechanical check at all: C3's door search asks for *the lowest CLEAN volume*, and "clean" is
 * `validatePlan` plus the coach objections — **§111 is in neither, below 42 km.** Measured before the ruling: the half
 * staged at C3's lowest door built **5.67×** off a runner who had never run, against **3.55×** for the ratified
 * marathon twin, with a green validator throughout (🩹 Willy, binding).
 *
 * ⚠️ IT BUILDS THE BLOCK AND DERIVES THE RATIO ITSELF. It shares the producer's CONSTRUCTION — the same plan, via
 * `raceBlockVerdict`, because a second generator would be a second answer — and shares none of its PREDICATE: the
 * producer's `BASE-BUILD-RATIO-OVER-CAP` objection is not read here. A checker that asks the producer whether the
 * producer was right is the `deloadCadence` flaw.
 *
 * ⚠️ EXEMPT WHERE `target_found` IS FALSE, AND THE REASON IS DOCTRINE, NOT CONVENIENCE. That is C4: no target fit
 * the runway, so the runner is staged at the seed door and **the checkpoint offers what builds rather than a block**.
 * There is no block being promised, so there is no ratio to bound. A plan that promised one WOULD be caught, because
 * the exemption keys on the plan's own `target_found`, which the producer sets only when a clean block was found.
 *
 * ⚠️ `warn`, NOT `error`, AND THAT IS A DELIBERATE ASYMMETRY WITH §111's OWN INVARIANT. `INV-PLAN-BASE-BUILD-RATIO`
 * is `error` because over the cap §111 REFUSES. Here nothing refuses: the rule disqualifies a DOOR, so a plan that
 * reaches the validator over the cap is a producer defect to be seen, not a plan to reject on save — and rejecting it
 * would turn a staged runner's saved plan into an error for a rule that was never a refusal
 * (`WIZARD-ZERO-VOLUME-REFUSAL-01` Am. 1: §111's scope ratified, not extended).
 */
export function validateStagedDoorRatio(plan: Plan): Violation[] {
  const staged = stagedRaceOf(plan)
  const input = (plan.meta as unknown as { generator_input?: GeneratorInput }).generator_input
  if (!staged || !input) return []
  if (baseBuildRatioApplies(staged.race_distance_km)) return []
  if (!staged.target_found) return []
  const d = stagedDisplay(plan)
  if (!d) return []
  // §18's guard, via the probe's own owner — this pairs a DOOR volume with the whole block's longest session.
  const raceInput = probeCheckpointInput(input, staged.door_km, plan.weeks ?? [])
  // 🔴 A VALIDATOR MAY NOT THROW, AND THIS ONE COULD — code review, 2026-11-06. `raceBlockVerdict` re-throws
  // anything that is not a DESIGNED refusal, and `InputFieldError` is not one (§55 answers it before generation).
  // So a stored staged plan whose `generator_input` is missing a field — `age`, say — made `validateStoredPlan`
  // THROW instead of returning violations, reaching `adjustmentEngine` and `/api/ops/plan-audit` unguarded. Every
  // other arm in this file is a pure read of the plan; this one regenerates, so it is the only one that can fail,
  // and the honest answer to "I could not build the block" is **no violation**, never a crash and never a pass
  // dressed as a check: the ratio is unknown, and `INV-PLAN-BASE-BUILD-RATIO` still backstops §111's own distances.
  //
  // ⚠️ IT ALSO COSTS A FULL GENERATION PLUS `auditPlanQuality` PER STORED STAGED PLAN. Accepted: it runs on save
  // and on audit, not per request, and the alternative is reading a stamp the producer wrote, which is the
  // `deloadCadence` flaw.
  let race: Plan | null = null
  // 🔴 A BROAD CATCH, ARGUED, AND I TRIED THE NARROW ONE FIRST AND MEASURED IT WRONG.
  //
  // Two rules collide here. **A validator must not throw** — every other arm in this file is a pure read, and this
  // is the only one that regenerates, so it is the only one that can fail; code review found it taking
  // `validateStoredPlan` down on a stored plan whose `generator_input` was missing a field, reaching
  // `adjustmentEngine` and `/api/ops/plan-audit` unguarded. **And a silent swallow must have a visible failure**
  // (`/ship`'s pre-ship gate, bought by four months of silent AI fallback).
  //
  // I first narrowed the catch to §55's input errors, reasoning that a genuine fault should propagate. Measured:
  // `generator_input.injury_history = 7` propagates a **TypeError**, so the narrow version still throws out of a
  // validator on corrupt stored data — it traded one rule for the other instead of satisfying both.
  //
  // ✅ SO THE CATCH IS BROAD AND SOMETHING MUST WATCH IT. This module is pure by `ENGINE-PURITY-GATE-01` and cannot
  // record an ops event, so the watcher has to be a test.
  //
  // 🔴 AND THE ORIGINAL WATCHER EXPIRED ONE DAY LATER (code review, 2026-11-07). This comment read
  // *"`invariantLiveness` IS THE VISIBILITY… the liveness harness mutates a staged half's door down to the on-ramp
  // floor and asserts this code wakes… if the swallow ever became universal the mutation would stop waking it"*.
  // **§111 Amendment 4 made that impossible.** Staging triggers only on `BaseVolumeError` and
  // `LongRunReadinessError`, both `>= 21 km`, and this rule's guard is `!baseBuildRatioApplies` — below 21 km since
  // Am. 4. The two conditions are disjoint, the mutation cannot wake it, and `INV-PLAN-STAGED-DOOR-RATIO` is
  // recorded `superseded` in the liveness baseline. ⚠️ **Measured, not declared: 0 staged plans below 21 km across
  // 920 production-shaped cases** — because "unreachable by construction" was the exact claim that proved false on
  // §113 the day before.
  //
  // ✅ REPLACEMENT WATCHER: `stagedHmDoor.test.ts` § *"part 2 STILL FIRES where it is now the only guard"* builds a
  // staged plan through the producer, re-points it at a 10K (where §111 is silent) and asserts this code is REACHED
  // and returns rather than throws. It was the only reference to `validateStagedDoorRatio` outside this file — there
  // were none before, which is how a load-bearing argument came to rest on a mechanism nobody had checked. The honest answer to "I could
  // not build the block" is no violation: the ratio is unknown, never a pass dressed as a check, and
  // `INV-PLAN-BASE-BUILD-RATIO` still backstops §111's own distances.
  try { race = raceBlockVerdict(raceInput, d.raceBlockStart).race } catch { return [] }
  if (!race) return []
  const { ratio, cap, minBaseKm } = baseBuildRatioOf(race, raceInput)
  if (ratio <= cap) return []
  return [{
    code: 'INV-PLAN-STAGED-DOOR-RATIO', principle_ref: 'CoachingPrinciples §116 Am. 11', severity: 'warn',
    week: staged.checkpoint_week,
    message: `Staged door ${staged.door_km} km/wk builds a race block of ${ratio.toFixed(2)}x, over §111's ${cap}x. `
      + `The door for a race §111 does not govern must reach at least ${minBaseKm} km/wk.`,
    actual: `${ratio.toFixed(2)}x at door ${staged.door_km}`,
    expected: `<= ${cap}x (door >= ${minBaseKm})`,
  }]
}


/**
 * `INV-PLAN-WALKRUN-START-PROGRESSION` — the walk-run start (§116 floor note; Coaching Board 2026-10-25, L1–L5).
 *
 * The level steps at most one a week up the ladder and never down; §3's deload holds the previous level; every week has
 * `WALK_RUN_START_SESSIONS` sessions (fewer only where the runner has fewer open days) of `WALK_RUN_START_MINS`; it ends
 * on §117's 6/1 before any running week; and every running week after it carries the run-walk pattern (L5).
 *
 * ⚠️ READS THE PLAN, never `walkRunSchedule`: a checker that shares the producer's schedule cannot catch it being wrong.
 * Only the ladder's ENDPOINTS come from config, which is what the board ruled.
 */
export function validateWalkRunStart(plan: Plan): Violation[] {
  const weeks = plan.weeks ?? []
  const wr = weeks.filter(w => w.phase === 'walk_run_start')
  const carried = (plan.meta as unknown as Record<string, unknown>).walk_run_carried === true
  const v: Violation[] = []
  const C = GENERATION_CONFIG
  const push = (week: number, message: string, actual: string, expected: string, severity: Violation['severity'] = 'error') => v.push({
    code: 'INV-PLAN-WALKRUN-START-PROGRESSION', principle_ref: 'CoachingPrinciples §116 (floor note), §117 Am. 7, §118 Am. 4',
    severity, week, message, actual, expected,
  })
  const input = (plan.meta as unknown as { generator_input?: GeneratorInput }).generator_input

  // 🔴 §117 Amendment 7 — THE ARM THAT ASKS WHETHER THE BLOCK SHOULD HAVE EXISTED.
  //
  // Every arm below validates a walk-run start's INTERNAL progression, and the function used to
  // return early unless one was already present. So its population excluded the only case that
  // matters here: a staged block whose runner cannot yet run continuously and was given continuous
  // running anyway. "The checker's population excludes the cases at risk" — measured at 108 of 372
  // such blocks before Am. 7.
  //
  // ⚠️ IT READS `walkRunStartPrescribed`, THE PRODUCER'S OWN PREDICATE, AND THE FIRST CUT DID NOT.
  // It tested `lr < WALK_RUN_START_MIN_LONGEST_RUN_KM` directly, so it backstopped only the
  // longest-run HALF of the routing condition: `/code-review` built a staged plan at cw 4 / lr 4
  // (below §116's volume floor of 6), stripped its walk-run weeks, and this returned `[]` — the same
  // "block that should have had one" gap, in the other half. Sharing the predicate is correct here:
  // the risk being guarded is the PRODUCER NOT APPLYING the rule, which a shared predicate catches,
  // not the rule itself being wrong (which is `deloadCadence.test.ts`'s case and is why THAT checker
  // must not share).
  //
  // ⚠️ ITS POPULATION IS STAGED PLANS ONLY, AND THAT IS A STATED LIMIT, NOT AN OVERSIGHT.
  // `validateStagedRace` is the only caller, and it returns early on a plan with no `staged_race`, so
  // §118's own producer (`generateGetRunningPlan`) is outside what this can see. Measured there:
  // `cw 2 / lr 0` and `cw 4 / lr 0` are BELOW §116's floor and still get continuous `Easy run: 2`,
  // against §116's own text ("below the floor, including 0, the runner starts with a WALK-RUN start").
  // Filed as `GETRUNNING-WALKRUN-FLOOR-01`; not introduced by Am. 7 and not fixed by it.
  //
  // ⚠️ ABSENCE IS NOT A VALUE — `walkRunStartPrescribed` falls back to the volume floor when the
  // runner has declared no longest run. On a post-checkpoint continuation `checkpointRaceInput` has
  // already rewritten the field to the OBSERVED run, so this reads the observed figure there.
  const stagedBlock = wr.length > 0 || weeks.some(w => w.phase === 'base_build')
  if (stagedBlock && wr.length === 0 && !carried
      && input && walkRunStartPrescribed(effectiveStartKm(input), input.longest_recent_run_km)) {
    const first = weeks.find(w => w.phase === 'base_build')
    // ⚠️ TWO SEVERITIES, AND THE SPLIT IS THE RULING BOUNDARY, NOT A TOLERANCE.
    // Below the VOLUME floor, §116's floor note is ratified and both producers now implement it, so a block
    // that still starts with continuous running is an `error`. At or above the floor the routing comes from
    // §117 Am. 7's longest-run half, which is ratified for a STAGED block and OPEN for §118's — reseeding that
    // producer's ramp at the floor cuts what the plan reaches (-11.1 km at 6 km/week, -33.9 at 12), which is
    // the hazard Am. 7's own narrowing exists to refuse. So on a non-staged plan that half is a `warn`: visible
    // and counted, never silent, and not throwing a build for a prescription nobody has ruled on.
    const ratified = !!stagedRaceOf(plan) || walkRunStartApplies(effectiveStartKm(input))
    push(first?.n ?? 1,
      ratified
        ? `This runner is routed to the walk-run start (declared longest run ${String(input.longest_recent_run_km)}km, weekly ${String(input.current_weekly_km)}km), but the block starts with continuous running (§117 Am. 7).`
        : `This runner's declared longest run is ${String(input.longest_recent_run_km)}km, under ${String(C.WALK_RUN_START_MIN_LONGEST_RUN_KM)}km, so §117 Am. 7 routes them to a walk-run start — but they are at or above §116's volume floor and this is not a staged plan, where applying it would cut what the plan builds. Open: GETRUNNING-WALKRUN-FLOOR-01, longest-run half.`,
      'continuous running', 'a walk-run start', ratified ? 'error' : 'warn')
  }

  if (wr.length === 0 && !carried) return v
  const isDeload = (w: Week) => w.type === 'deload' || w.badge === 'deload'
  const runs = (w: Week) => (Object.values(w.sessions ?? {}) as (Session | undefined)[])
    .filter((s): s is Session => !!s && s.type !== 'rest' && s.type !== 'cross-train' && s.type !== 'strength')
  // A level's position: run minutes, then a shorter walk ranks higher (5/2 below 6/1).
  const rank = (l: { run_mins: number; walk_mins: number }) => l.run_mins * 10 - l.walk_mins
  const openDays = 7 - new Set((input?.days_cannot_train ?? []).map(d => String(d).slice(0, 3).toLowerCase())).size
  const wantSessions = Math.min(C.WALK_RUN_START_SESSIONS, openDays)

  const firstRun = weeks.findIndex(w => w.phase === 'base_build')
  const lastWr = weeks.reduce((at, w, i) => (w.phase === 'walk_run_start' ? i : at), -1)
  if (firstRun >= 0 && firstRun < lastWr) push(weeks[firstRun].n, `A running week (W${weeks[firstRun].n}) comes before the walk-run start ends.`, `W${weeks[firstRun].n}`, 'after the walk-run start')

  let prev: number | null = null
  let prevRun = 0
  for (const w of wr) {
    const ss = runs(w)
    if (ss.length !== wantSessions) push(w.n, `Walk-run week W${w.n} has ${ss.length} sessions; the walk-run start is ${wantSessions} a week.`, `${ss.length}`, `${wantSessions}`)
    const levels = ss.map(s => s.walk_run_level)
    if (levels.some(l => !l) || ss.some(s => s.duration_mins !== C.WALK_RUN_START_MINS)) {
      push(w.n, `Walk-run week W${w.n} has a session without its level or not ${C.WALK_RUN_START_MINS} minutes.`, 'missing level / duration', `${C.WALK_RUN_START_MINS} min with a level`)
      continue
    }
    const r = Math.max(...levels.map(l => rank(l!)))
    if (Math.min(...levels.map(l => rank(l!))) !== r) push(w.n, `Walk-run week W${w.n} mixes levels.`, 'mixed', 'one level a week')
    if (prev === null) {
      // E3: a RESUMED walk-run start begins (and holds) at §117's 6/1, never at 1/2.
      const resumed = (plan.meta as unknown as Record<string, unknown>).walk_run_resumed === true
      const first = resumed
        ? { run_mins: C.FINISH_GOAL_RUNWALK_RUN_MINS, walk_mins: C.FINISH_GOAL_RUNWALK_WALK_MINS }
        : { run_mins: C.WALK_RUN_START_RUN_MINS, walk_mins: C.WALK_RUN_START_WALK_MINS }
      if (r !== rank(first)) push(w.n, `The walk-run start begins at ${levels[0]!.run_mins}/${levels[0]!.walk_mins}, not ${first.run_mins}/${first.walk_mins} (${resumed ? 'E3, resumed' : 'L2'}).`, `${levels[0]!.run_mins}/${levels[0]!.walk_mins}`, `${first.run_mins}/${first.walk_mins}`)
    } else if (isDeload(w)) {
      if (r !== prev) push(w.n, `Deload week W${w.n} does not hold the previous level (§3, Q3).`, 'changed', 'held')
    } else if (r < prev) {
      push(w.n, `Walk-run week W${w.n} steps DOWN the ladder.`, 'down', 'up one level or held')
    } else if (r > prev) {
      // Up exactly one level: one more run minute at the same walk, or the last step onto §117's 6/1.
      const l = levels[0]!
      const last = l.run_mins === C.FINISH_GOAL_RUNWALK_RUN_MINS && l.walk_mins === C.FINISH_GOAL_RUNWALK_WALK_MINS
      if (l.run_mins - prevRun !== 1 || (!last && l.walk_mins !== C.WALK_RUN_START_WALK_MINS)) {
        push(w.n, `Walk-run week W${w.n} steps more than one level (to ${l.run_mins}/${l.walk_mins}).`, `${l.run_mins}/${l.walk_mins}`, 'one level up')
      }
    }
    prev = r
    prevRun = levels[0]!.run_mins
  }
  const end = { run_mins: C.FINISH_GOAL_RUNWALK_RUN_MINS, walk_mins: C.FINISH_GOAL_RUNWALK_WALK_MINS }
  if (wr.length > 0 && prev !== null && prev !== rank(end)) push(wr[wr.length - 1].n, `The walk-run start ends below §117's ${end.run_mins}/${end.walk_mins}.`, 'below', `${end.run_mins}/${end.walk_mins}`)
  for (const w of weeks.filter(x => x.phase === 'base_build')) {
    if (runs(w).some(s => !s.run_walk_strategy)) push(w.n, `Running week W${w.n} after a walk-run start drops the run-walk pattern (L5, Willy).`, 'continuous', 'run-walk')
  }
  return v
}
