// ADR-027 B8 — the one figure the nightly verifier shadow carried that outlives the old checker: how many live
// plans hold a rule that could not be evaluated.
//
// Until B8 the audit ran the old checker beside the gate and compared them (`verifierShadow.ts`, deleted with it).
// With the old checker gone there is nothing to compare, but a predicate that throws on a live plan reports itself
// only as an `unverified` finding, and a nightly zero here is B8's exit condition ("nightly verifier green").
import type { Violation } from '@/lib/engine'

export interface VerifierUnverifiedSummary {
  plans_checked: number
  /** Plans the gate threw on, so judged not at all. Counted beside the unverified figures because a fleet where
   *  every plan threw would otherwise read as zero unverified (code review, B8). */
  plans_not_judged: number
  /** Plans holding at least one rule that could not be evaluated. */
  plans_unverified: number
  /** Unverified findings across the fleet. */
  unverified: number
  unverified_by_rule: Record<string, number>
}

/** One entry per plan the gate judged: its full finding list. The tag is the gate's (`Violation.unverified`), set
 *  from the verifier's own `isUnverified`, never a string match here. A plan with no date is NOT tagged (its refusal
 *  is a data condition, not a crash) and the audit counts it apart as `plans_no_date`. */
export function summariseUnverified(judged: readonly (readonly Violation[])[], notJudged: number): VerifierUnverifiedSummary {
  const byRule: Record<string, number> = {}
  let plans = 0, total = 0
  for (const vs of judged) {
    const u = vs.filter(v => v.unverified)
    if (!u.length) continue
    plans++
    total += u.length
    for (const v of u) byRule[v.code] = (byRule[v.code] ?? 0) + 1
  }
  return { plans_checked: judged.length, plans_not_judged: notJudged, plans_unverified: plans, unverified: total, unverified_by_rule: byRule }
}
