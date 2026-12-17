# Coaching Board — build long-run step-back beside a deload (DELOAD-DELIVERED-REDUCTION-01)

**Date:** 2026-12-17 · **Ruling:** CORRECT WITH AMENDMENT · **Principle:** §9 Amendment 6

## The question
`applyLongRunStepBacks` cut every 3rd build long run by 20% without checking what came next, so a step-back could land in the week
before a §3 deload. That week became the cut one and the deload then delivered more than the week it followed.

## Ruling
The step-back is never placed in the week before a deload; it moves one build long run earlier. McMillan's amendment: never in the
week after one either, where it would make a second easy week from the other side, so a step-back landing there is skipped.
The two config numbers gain their principle and leave `configPrincipleSync`'s `KNOWN_MISSING`.

## Measured (cohortGrid every 3rd row, 13,232 plans, before → after)
- Step-backs in the week before a deload: 1,421 weeks / 1,419 plans → 0.
- `INV-PLAN-DELOAD-IS-A-REDUCTION`: 1,448 → 1,306. The rest is `DELOAD-LR-CUT-YIELD-01`'s question.
- Full scorecard: `DELOAD-NOT-A-REDUCTION` 2,863 → 2,686, `DELOAD-HARDER-THAN-PRIOR` 1,552 → 1,402, `LOADING-WEEK-JUMP-30`
  1,609 → 1,579, `LONG-RUN-STEP-OVER-5KM` 321 → 302.
- Costs: `QUALITY-SHARE-35` 579 → 586; `DELOAD-SHALLOW@targetedGrid` 840 → 895 (total 4,919 → 4,863); `audit:plans`
  `LONG-RUN-SHORT` +2 marathons (seen after the sitting, declared here); cohort shape: maintenance 55.1% → 54.8%.
  `measure:fitness` unchanged.

## Variants measured and rejected
Skipping the pre-deload step-back outright (rather than moving it) removed the same deloads but kept fewer step-backs, and moved the
long-run maximum out of peak on 45 of 600 plans against a baseline of 42.

## What the check does not cover
`INV-PLAN-STEPBACK-NOT-BESIDE-DELOAD` covers the week before a deload only. After a deload, a capped return reads the same as a
step-back (1,406 cohort weeks on the fixed engine, none of them §9's), so that half is the engine's rule and its unit test.
