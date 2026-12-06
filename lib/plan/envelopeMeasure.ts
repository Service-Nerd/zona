/**
 * ENVELOPE MEASURE — the single owner of "what is our fit-for-purpose rate?".
 *
 * ⚠️ WHY THIS EXISTS. The rates lived only as FLOORS inside
 * `useCaseEnvelope.test.ts`, which is a ONE-SIDED gate: a drop fails the build
 * and a rise is silent. So the question the founder actually asks between
 * sittings — *"is this better or worse than last time, and where?"* — had no
 * mechanical answer, and the numbers had to be re-derived by hand each round.
 * That is the same shape as the defect that made the board appear to change
 * its mind: a measurement nobody wrote down.
 *
 * ⚠️ ONE OWNER, TWO CONSUMERS. `scripts/measure-envelope.ts --write` records
 * the baseline; `useCaseEnvelope.test.ts` compares against it. Both call this.
 * A second copy of the computation would drift, which this repo has paid for
 * in the deload cadence, the tier ladder and the session-distance expression.
 */

import { generateRulePlan } from './ruleEngine'
import { gateViolations } from '@/lib/engine/gate'
import { isDesignedRefusal } from './designedRefusal'
import { auditPlanQuality, objectionsOnly, watchedOnly } from './planQuality'
import { distanceEnvelope, DISTANCE_BANDS, ENVELOPE_PLAN_START } from './useCaseEnvelope'
import { getRunningApplies, generateGetRunningPlan } from './getRunningPlan'
import { weeksBetweenLocal } from './length'
import { BaseVolumeError } from './baseVolume'
import { stagingApplies, stagingDoorKm } from './stagedRacePlan'
import { scoreStagedCase } from './stagedScore'
import { onRampEnabled } from './baseBuildOnRamp'

/** §44's standard: a refusal must say what to do NEXT, never just "no". */
export const REFUSAL_NAMES_NEXT_STEP = /get to|come back|build to|at least|first|instead|about \d/i

export interface DistanceMeasure {
  /**
   * ⚠️ THE DENOMINATOR CHANGED — ZERO-REJECTION-SERVED-01, Coaching Board
   * 2026-09-23 sitting 2. Read this before comparing to any round before it.
   *
   * A refusal that hands the runner a validated §118 get-running plan is
   * **excluded from this rate**, neither pass nor fail. It is reported as
   * `servedRefusedPct` instead.
   *
   * 🔴 **HUTCHINSON, BINDING: THIS IS A CORRECTION, NEVER AN IMPROVEMENT.**
   * *"The engine did not get better. Nothing about the plans changed. If this
   * board re-scores and the marathon reads ~91%, not one runner is served
   * differently than they were yesterday."* `fitPctPreCorrection` is retained
   * beside it for exactly that reason: a number that rises because its
   * definition moved must never be readable as progress.
   */
  fitPct: number
  /**
   * The same rate under the PRE-correction definition, where every designed
   * refusal scored FAIL. Amendment 1. Retained so no round can quote the new
   * number without the old one being one field away.
   */
  fitPctPreCorrection: number
  /**
   * WATCHED (amendment 2, Seiler + Sims) — refused by the engine AND offered a
   * §118 plan. Neither scored nor hidden. **A watched quantity nobody reads is
   * a hidden one**, so `measure-envelope.ts` prints it every run.
   */
  servedRefusedPct: number
  /**
   * WATCHED — of the runners this band refuses AND serves, how many does the
   * get-running plan build far enough to reopen the race door?
   *
   * ⚠️ **PER BAND, NEVER AVERAGED (amendment 4, McMillan).** 80.3% at 4 km/week
   * and 100% at 15 are different promises to different people, and a single
   * product figure hides the runner who cannot get there. `null` when the band
   * refuses nobody with a base target to reach.
   */
  doorPct: number | null
  /**
   * Refused and NOT served — no §118 plan at all. **Still a scored FAIL**
   * (amendment 3, Hutchinson): the exemption is for runners who receive a plan,
   * never for the refusal type.
   */
  unservedRefusedPct: number
  refusedPct: number
  refusedWithoutNextStepPct: number
  invalidPlans: number
  objections: Record<string, number>
  /**
   * RUBRIC-GAPS-01(a) — exempted rules, counted but NOT scored.
   *
   * `DAYS-SHORT-SILENCED` is the §18 Am. exemption that raises the
   * fit-for-purpose rate by ~18.7pp. **A rate that climbs means the exemption
   * is carrying more than it was measured carrying.** It is reported beside
   * the fit rate so the two can never drift apart unobserved.
   */
  watched: Record<string, number>
  /**
   * NO-RUNNER-TURNED-AWAY-01 (Q4) — share of the population that §111 would refuse and that is given a STAGED race
   * plan instead. Zero unless staging is on. A staged case is not a refusal: it is scored in `fitPct` as fit only if
   * its composed plan is clean (`stagedScore.ts`), at the door, the best case.
   */
  stagedPct: number
  /** Of the population, the share whose staged composed plan is clean. */
  stagedCleanPct: number
  /** Coach objections and refusals on the staged composed plans, by code. Kept apart from `objections`, so a staged
   *  plan's problems are seen as the staged plan's, not diluted into the race-plan population. */
  stagedObjections: Record<string, number>
}
export interface EnvelopeMeasure {
  stride: number
  productFitPct: number
  byDistance: Record<string, DistanceMeasure>
}

const pc = (n: number, d: number) => d > 0 ? +(n / d * 100).toFixed(1) : 0

/**
 * @param stride coprime sampling stride. The default matches the gate; the
 *   script can pass 1 for the exhaustive run. Sampling was validated against
 *   the full population when the envelope shipped (75.5% vs 75.4%).
 */
const dayBefore = (iso: string) => new Date(Date.parse(iso + 'T00:00:00Z') - 864e5).toISOString().slice(0, 10)

/**
 * @param opts.staging score §111 refusals as STAGED race plans (NO-RUNNER-TURNED-AWAY-01). Defaults to what the
 *   product does: `onRampEnabled()`, the flag the engine reads. ⚠️ The CI baseline is therefore SHIPPED behaviour;
 *   the staged numbers are produced by passing `staging: true` explicitly (`measure:envelope -- --staging`), and the
 *   baseline moves only when the flag does, with a declared re-baseline.
 */
export function measureEnvelope(stride = 29, opts: { staging?: boolean } = {}): EnvelopeMeasure {
  const staging = opts.staging ?? onRampEnabled()
  const byDistance: Record<string, DistanceMeasure> = {}
  let prodFit = 0, prodTot = 0

  for (const band of DISTANCE_BANDS) {
    let total = 0, fit = 0, refused = 0, noNextStep = 0, invalid = 0
    // ZERO-REJECTION-SERVED-01 — refused AND handed a §118 plan.
    let servedRefused = 0, doorEligible = 0, doorReached = 0
    let staged = 0, stagedClean = 0
    const stagedObjections: Record<string, number> = {}
    const objections: Record<string, number> = {}
    const watched: Record<string, number> = {}

    for (const c of distanceEnvelope(band.value).filter((_, i) => i % stride === 0)) {
      total += c.weight
      let plan
      // 🔴 ENVELOPE-CLOCK-01 — PINNED. This passed no `planStart`, so the engine started every envelope plan on the
      // REAL next Monday and ignored the input's own `plan_start`; on 2026-10-19 that moved every plan a week and the
      // suite went red overnight. The missed twin of TEST-CLOCK-PREPTIME-01, whose gate only walked *.test.ts.
      // `today` is the day before the start: exactly the conditions the baseline was recorded under (a Sunday,
      // next Monday's plan), so the pin reproduces the measurement rather than inventing a new one.
      try { plan = generateRulePlan(c.input, 'paid', ENVELOPE_PLAN_START, undefined, dayBefore(ENVELOPE_PLAN_START)) }
      catch (e) {
        if (!isDesignedRefusal(e)) { invalid++; continue }
        // NO-RUNNER-TURNED-AWAY-01 (Q4) — with staging on, a §111 refusal that can be staged is NOT a refusal: the
        // runner gets a plan for the race, scored as its composed plan. Answered before the refusal is counted.
        // ⚠️ The engine's own decision (`stagingDoorKm`), so a refusal the engine stages is one this scores: §111's,
        // and since Phase D §113's below the running floor.
        const ci = c.input as unknown as Record<string, string>
        const ps = ci.plan_start ?? ENVELOPE_PLAN_START
        const door = staging ? stagingDoorKm(e, c.input, ps) : null
        if (door !== null) {
          if (stagingApplies(c.input, door, weeksBetweenLocal(ps, ci.race_date))) {
            const sc = scoreStagedCase(c.input, ps, door)
            if (sc) {
              staged += c.weight
              if (sc.clean) { stagedClean += c.weight; fit += c.weight }
              for (const code of [...sc.objectionCodes, ...sc.errorCodes, ...(sc.refusedAtCheckpoint ? [`REFUSED-AT-CHECKPOINT:${sc.refusedAtCheckpoint}`] : [])])
                stagedObjections[code] = +(((stagedObjections[code] ?? 0) + c.weight)).toFixed(6)
              continue
            }
          }
        }
        refused += c.weight
        // ⚠️ THE BAR MOVED ON 2026-09-20 AND THIS IS THE LINE THAT MOVED.
        //
        // This used to read: "a CORRECT refusal is a fit-for-purpose outcome —
        // but only when it names a next step", and it counted such a refusal as
        // FIT. That was §44's standard, and under it the marathon scored 90.1%.
        //
        // The founder's standard is now explicit and different: **"if someone
        // comes to our platform and asks for a run, we can't just say no, go
        // away"** — a refusal must lead to a PLAN, not to advice, however well
        // the advice is worded. Under that bar a refusal is a DROPOUT.
        //
        // Measured the day the bar moved: marathon **90.1% -> 79.3%**, and the
        // whole 10.8-point gap is refusals that were being scored as successes.
        // Every other distance is unchanged, because no other distance refuses
        // anyone: 5K 100%, 10K 100%, HM 96.2%, 50K 100%, 100K 100%.
        //
        // ⚠️ `refusedWithoutNextStepPct` IS KEPT AND STILL MEASURED. §44's
        // obligation did not go away — a refusal that says nothing is still
        // worse than one that names a next step, and losing that distinction
        // would hide a regression inside a number that is already failing.
        if (!REFUSAL_NAMES_NEXT_STEP.test(e instanceof Error ? e.message : String(e))) noNextStep += c.weight

        // ── ZERO-REJECTION-SERVED-01 (Coaching Board 2026-09-23, sitting 2) ──
        //
        // The bar above was ruled on 2026-09-20 at 16:34. §118 shipped the SAME
        // DAY, and since then a refusal DOES lead to a plan: `/api/generate-plan`
        // catches this throw and offers a get-running plan. `ZERO-REJECTION-01`
        // is not wrong; the world it described changed underneath it nine hours
        // after it was written.
        //
        // ⚠️ CALLS THE SAME TWO OWNERS THE ROUTE CALLS, never a copy of its
        // rule, so the measure and the product cannot drift.
        //
        // ⚠️ AND IT IS NOT SCORED AS A PASS. §118 is not a marathon plan, and
        // counting it as one re-imports the exact dishonesty ZERO-REJECTION-01
        // removed. It leaves the denominator; it never joins the numerator.
        if (!getRunningApplies(c.input)) continue      // amendment 3: still a FAIL
        servedRefused += c.weight
        const minBase = (e as { base?: { min_base_km?: number } }).base?.min_base_km
        // Only a BaseVolumeError names a door. A prep-time or days refusal has no
        // base target, so it is served but NOT door-eligible — counting it either
        // way would invent a denominator.
        if (typeof minBase !== 'number') continue
        doorEligible += c.weight
        try {
          const ci = c.input as unknown as Record<string, string>
          const ps = ci.plan_start ?? '2026-11-02'
          const { endsAtKm } = generateGetRunningPlan(c.input, ps, weeksBetweenLocal(ps, ci.race_date))
          if (endsAtKm >= minBase) doorReached += c.weight
        } catch { /* served, but the plan does not reach the door */ }
        continue
      }
      const m = plan.meta as unknown as Record<string, unknown>
      const maintDeclared = m.volume_profile === 'maintenance' && !!m.volume_constraint_note
      // A rule that could not be evaluated counts as an error, as `enforceViolations` does (ADR-027 B8).
      const errs = gateViolations(plan, c.input, 'saved').filter(v => v.severity === 'error' || v.unverified)
      if (errs.length) invalid++
      // §23 licenses a declared maintenance plan that does not build — the
      // reconciliation an earlier audit made for 15,236 findings.
      const all = auditPlanQuality(plan, c.input)
        .filter(o => !(o.code === 'NEVER-BUILDS' && maintDeclared))
      // RUBRIC-GAPS-01(a) — WATCHED quantities are exempted rules, counted and
      // reported but never scored. Scoring them would re-impose a rule the
      // board deliberately relaxed; hiding them would make the relaxation
      // invisible, which is how an exemption becomes a moved goalpost.
      const objs = objectionsOnly(all)
      for (const o of objs) objections[o.code] = +(((objections[o.code] ?? 0) + c.weight)).toFixed(6)
      for (const w of watchedOnly(all)) watched[w.code] = +(((watched[w.code] ?? 0) + c.weight)).toFixed(6)
      if (!errs.length && !objs.length) fit += c.weight
    }

    // THE DENOMINATOR. A served refusal is neither pass nor fail, so it leaves
    // the population being scored rather than counting against it.
    const scored = total - servedRefused
    byDistance[String(band.value)] = {
      fitPct: pc(fit, scored),
      fitPctPreCorrection: pc(fit, total),
      servedRefusedPct: pc(servedRefused, total),
      doorPct: doorEligible > 0 ? pc(doorReached, doorEligible) : null,
      unservedRefusedPct: pc(refused - servedRefused, total),
      refusedPct: pc(refused, total),
      refusedWithoutNextStepPct: pc(noNextStep, total),
      invalidPlans: invalid,
      objections: Object.fromEntries(
        Object.entries(objections).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, pc(v, total)])),
      watched: Object.fromEntries(
        Object.entries(watched).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, pc(v, total)])),
      stagedPct: pc(staged, total),
      stagedCleanPct: pc(stagedClean, total),
      stagedObjections: Object.fromEntries(
        Object.entries(stagedObjections).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, pc(v, total)])),
    }
    // The product rate uses the SAME corrected denominator as the per-distance
    // rate. Mixing the two would produce a whole-product figure that no distance
    // rolls up to.
    prodFit += fit * band.weight
    prodTot += scored * band.weight
  }

  return { stride, productFitPct: pc(prodFit, prodTot), byDistance }
}

// ── ENVELOPE-BASELINE-UNGATED-01 — every recorded field is compared ───────────────────────────────────────────────────
// The baseline recorded 60 numbers and the gate compared 7 (`fitPct` per distance and the whole-product rate), so a
// number in the fixture READ as measured and gated when it was merely written down: `doorPct`, the figure §117 Am.4
// requires per band, had no gate at all. One comparator, shared by the test and `measure-envelope.ts`, so the
// script's diff and the build's verdict cannot disagree.
//
// Typed `Record<keyof DistanceMeasure, …>`, so a new field does not compile until it declares a tolerance. The
// measurement is deterministic (clock pinned, ENVELOPE-CLOCK-01), so a tolerance is not noise allowance: it is how far
// a field may move before the move must be DECLARED with `--write`.

/** pp a field may move before it counts as a move. 0 = any change. */
export const ENVELOPE_TOLERANCE: Readonly<Record<keyof DistanceMeasure, number>> = {
  fitPct: 0.6,                  // unchanged from the original gate
  fitPctPreCorrection: 0.6,     // the same rate under the old bar; moves with fitPct
  servedRefusedPct: 0.3,        // a share of runners refused: refusals are designed, so a move is a rule changing
  unservedRefusedPct: 0.3,
  refusedPct: 0.3,
  doorPct: 0.5,                 // §117 Am.4's figure; null <-> a number is always a move
  refusedWithoutNextStepPct: 0, // also hard-gated at 0 by the floors test
  invalidPlans: 0,              // a count of plans failing the constitution
  objections: 0.5,              // per objection code; a code appearing or vanishing counts from 0
  watched: 0.5,                 // per watched code, likewise
  stagedPct: 0.3,               // NO-RUNNER-TURNED-AWAY-01: a share of the population, like the refusal shares
  stagedCleanPct: 0.3,
  stagedObjections: 0.5,        // per code, counted from 0, like objections
}
export const ENVELOPE_PRODUCT_TOLERANCE = 0.6

/** Every field that moved beyond its tolerance, as readable lines. Empty means unchanged. */
/** `exact` reports every change, however small (the script's view); the default applies the tolerances (the gate's). */
export function envelopeMoves(now: EnvelopeMeasure, was: EnvelopeMeasure, { exact = false }: { exact?: boolean } = {}): string[] {
  const moves: string[] = []
  const num = (label: string, a: number | null | undefined, b: number | null | undefined, tolerance: number) => {
    const tol = exact ? 0 : tolerance
    if (a == null || b == null) { if ((a == null) !== (b == null)) moves.push(`${label}: ${b ?? 'null'} -> ${a ?? 'null'}`); return }
    const d = +(a - b).toFixed(1)
    if (Math.abs(d) > tol) moves.push(`${label}: ${b} -> ${a} (${d > 0 ? '+' : ''}${d}, tolerance ${tolerance})`)
  }
  if (now.stride !== was.stride) moves.push(`stride: ${was.stride} -> ${now.stride} (a different sample, not a move)`)
  num('WHOLE PRODUCT fitPct', now.productFitPct, was.productFitPct, ENVELOPE_PRODUCT_TOLERANCE)
  for (const d of Array.from(new Set(Object.keys(now.byDistance).concat(Object.keys(was.byDistance))))) {
    const a = now.byDistance[d], b = was.byDistance[d]
    if (!a || !b) { moves.push(`distance ${d}: ${b ? 'present' : 'absent'} -> ${a ? 'present' : 'absent'}`); continue }
    for (const f of Object.keys(ENVELOPE_TOLERANCE) as (keyof DistanceMeasure)[]) {
      const tol = ENVELOPE_TOLERANCE[f]
      if (f === 'objections' || f === 'watched' || f === 'stagedObjections') {
        const am = a[f] ?? {}, bm = b[f] ?? {}
        for (const k of Array.from(new Set(Object.keys(am).concat(Object.keys(bm))))) num(`distance ${d} ${f}.${k}`, am[k] ?? 0, bm[k] ?? 0, tol)
      } else {
        num(`distance ${d} ${f}`, a[f] as number | null, b[f] as number | null, tol)
      }
    }
  }
  return moves
}
