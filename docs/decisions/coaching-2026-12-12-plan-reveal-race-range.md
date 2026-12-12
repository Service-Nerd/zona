# Coaching Board — PLAN-REVEAL-RACE-RANGE-01 (re-sitting of §109)

**Date:** 2026-12-12 · **Trigger:** founder asked to re-open §109 for the plan reveal (no doctrine file edited) · **Ruling:** INCORRECT (§109 re-affirmed)

**Proposed change.** At the plan reveal, show an estimated race-day finish range, as Runna does ("Estimated Race Time 3:41–4:07").

## Conflict scan
- **§109** forbids it in terms: *"no projected race-day finish"*. This is a direct reversal, not an extension.
- **§44** (fabricated precision), whose reasoning §109 adopted.
- **§109 Am. 1** (no measurement: state the band, not the time). 58% of plans carried no benchmark when TT-PRICING-CLAIM-01 measured it.
- **§120** already gives a time-goal runner the honest answer: their own goal, framed by `goal_beyond_measured_fitness` / `goal_pace_reach`.

## New evidence since 2026-09-12
A re-sitting needs evidence the first sitting lacked. Measured on production today:
- 47 plans; 12 have a race date in the past; 5 of those carry a benchmark.
- **0 of those 5 have a run logged on race day.** We hold zero benchmark-to-result pairs, so a range's width cannot be calibrated against a single outcome.
- **No fitness-gain model exists in the engine.** Every pace is derived from current VDOT; nothing models VDOT at race day. A race-day range would need a new model, invented for this surface.

The only new input is that a competitor shows one. That is evidence about the market, not about the claim.

## Seats
- **Hutchinson (chair):** A race-day range is a forecast of adaptation. We have no outcomes to check it against and no model to produce it. Runna's range is ~11% wide; ours would be a width we chose, which is §44's fabricated precision with two numbers instead of one.
- **Seiler:** Early gains are the cheap ones. Any gain curve fitted to them overstates the end of a block, most for the runners with least history.
- **McMillan:** Runners like the number, and a coach would give one, but a coach gives it after seeing the workouts. At the reveal we have seen none.
- **Willy:** Unchanged from 2026-09-12: a fast end becomes an unsupervised target, and that is how an easy plan gets run too fast from week 1.
- **Sims:** A range set from one benchmark reads as a verdict. With no cycle data and no outcome data, the variance for women is unknown, so the width is a guess for them in particular.

## Ruling
**INCORRECT.** §109 stands. No race-day projection at the reveal, free or paid.

**What would make it correct:** (1) benchmark-to-race-result pairs from our own runners, enough to state an error band (the board will name N when there is data to size it against); (2) a gain model whose band contains those results; (3) an invariant that the shown range is that model's output. Until then the reveal may show where the runner is now (§109 allows a current estimate, labelled as today) and, for a time goal, their own goal framed by §120.

**SLT escalation:** none. The Coaching Board's INCORRECT is a veto (ADR-017); free vs paid does not arise.

**Artifacts:** none (no principle change). Existing enforcement: `lib/coaching/raceProjectionHonesty.test.ts`.
