// §1's plan-wide quality count — a shared classifier, read by the checker and the planner (ADR-027 B4y).
//
// Moved verbatim out of `invariants.ts`, which L3 may not import (ARCH-ENG-001): the §1 yield in the planner
// must read THE CHECK'S OWN COUNT (INTENSITY-RUNWAY-01, below), so it cannot keep a copy, and the checker
// cannot be imported. A neutral owner both import is the only shape that keeps one definition.
import { isQualitySession } from './sessionRole'

/** §1 — the plan-wide quality count, the ONE definition: read by INV-PLAN-INTENSITY-DISTRIBUTION and by
 *  the planner's §1 yield (`lib/engine/planner/buildPlan.ts`). Until INTENSITY-RUNWAY-01 the yield carried its own copy that counted time trials as quality
 *  and left race sessions out of the denominator, so it saw a higher share than the check and converted sessions the
 *  check never asked for (5 in one 36-week 100 km plan that did not breach at all). */
export function isRunningSession(sn: { type?: string } | null | undefined): boolean {
  return !!sn && sn.type !== 'rest' && sn.type !== 'strength' && sn.type !== 'cross-train'
}
export function planQualityCounts(weeks: readonly { sessions: Record<string, unknown> }[]): { running: number; hard: number } {
  let running = 0, hard = 0
  for (const w of weeks) for (const sn of Object.values(w.sessions) as ({ type?: string } | null | undefined)[]) {
    if (!isRunningSession(sn)) continue
    running++
    if (isQualitySession(sn)) hard++
  }
  return { running, hard }
}
