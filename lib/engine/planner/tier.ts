// L3 — the tier a plan is generated at. ONE declaration (ADR-027 B4x).
//
// It used to live in `ruleEngine.ts`, which L3 may not import (ARCH-ENG-001), so `longRunPlace.ts` and
// `qualityPlace.ts` each wrote the union out again and stated the cost: a fourth tier added in one place
// would silently widen nowhere else. `ruleEngine.ts` now re-exports this one, and so do they.
export type Tier = 'free' | 'trial' | 'paid'
