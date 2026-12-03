// ENGINE-TIER-GATE-PLACEMENT-01 (2026-12-03) — what is left of `canUseFeature.ts` after the tier
// policy moved out, and the file is renamed because the name was the lie.
//
// 🔑 `isPaidDistance` STAYS IN THE ENGINE and the other four left, and the line between them is
// **does it take a `UserTier`**. This one does not: it asks the plan-signature table whether a
// distance is offered on the free tier, which is a property of `PLAN_SIGNATURES` — engine config.
// `canUseFeature`, `isFeatureAllowed`, `canGenerateDistance` and `CanUseResult` all take a tier and
// decide what it buys, which ADR-003 puts at the route boundary. They are `lib/featureAccess.ts`.
//
// ⚠️ IT IS WHY THIS WAS A SPLIT AND NOT A MOVE. `lib/plan/wizardOptions.ts` needs it — six times,
// to mark which wizard distances are paid — and that file is `ADR027-B0-GOLDEN-CORPUS`'s single
// owner of the wizard option lists, placed inside the engine deliberately so the golden corpus and
// `wizardShape.ts` read the same values instead of copying them. So the engine still needs this
// one predicate, and `lib/featureAccess.ts` imports it back for `canGenerateDistance`.

import { PLAN_SIGNATURES } from './planSignatures'
import { raceDistanceKey } from './generationConfig'

/**
 * Is this race distance behind the paywall? A question about the SIGNATURE TABLE, not about a user:
 * no tier argument, by design, which is what keeps it on this side of the boundary.
 */
export function isPaidDistance(raceDistanceKm: number): boolean {
  return !PLAN_SIGNATURES[raceDistanceKey(raceDistanceKm)].free_tier_available
}
