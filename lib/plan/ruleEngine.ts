// FREE — rule engine. ⚠️ RE-EXPORTS ONLY (ADR-027 B4z, 2026-12-05).
//
// Every name this module exports has ONE owner elsewhere, and this file holds no code of its own: it exists so the
// files that import `@/lib/plan/ruleEngine` are unchanged while the strangler finishes. Where each name lives:
//   · `generateRulePlan` — `ruleGeneration.ts`: §95 Am. 1's deload yield and §98's onset ladder, judged by the gate,
//     around L3's `buildPlan` (`lib/engine/planner/buildPlan.ts`);
//   · `vdotFor`, `derivedLevelsFor`, `applyRecalibration` — `wallClock.ts`, the one wall-clock read;
//   · everything else — the L3 module or `lib/plan` leaf named on its line below.
// Delete this file when nothing imports it (B7). The history of each move is in that module's header and in
// `docs/contracts/engine.md § L3`.

export { generateRulePlan } from './ruleGeneration'
export { vdotFor, derivedLevelsFor, applyRecalibration } from './wallClock'
export { velocityAtFraction, paceAtFraction, formatPace, paceBandStr, buildPaceFromVDOT } from './paceBands'
export type { PaceGuide } from './paceBands'
export { parseBenchmarkTime, calcVDOT } from './vdot'
export { calcVDOTFromBenchmark, applyVdotDiscount, buildFallbackPace, storedFallbackPace } from './runnerPace'
// `sumWeeklyKm` — `deliveredVolume.test.ts` asserts the two names are the same function object.
export { sumWeeklyKm } from '@/lib/engine/planner/deliveredVolume'
export { refreshWeekCopyIfStale } from '@/lib/engine/planner/weekCopy'
export { INTENSITY_YIELD_NOTE, INTENSITY_YIELD_WEEK_THEME, currentRacePaceStr } from '@/lib/engine/planner/paceLevel'
export { repriceWeeksFrom } from '@/lib/engine/planner/recalibration'
export type { Tier } from '@/lib/engine/planner/tier'
