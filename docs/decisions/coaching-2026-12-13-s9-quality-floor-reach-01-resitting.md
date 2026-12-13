# Coaching Board — S9-QUALITY-FLOOR-REACH-01 option B, re-sitting (2026-12-13)

**Why it sat again.** The 2026-11-20 ruling (option B, §40b Am. 5) made `measure:fitness` identical a binding
condition. Built as ruled, it was not identical, and an effect that sitting never measured surfaced: plan metadata.

## Evidence (cohortGrid + targetedGrid in full, 45,908 served plans, before/after dumps of the same build)

- Hill plans changed 8,376 (21.07%) + 136 (2.21%); hill km median 7 → 6 (cohort), range 5–11.5 → 5–7.5.
- **0 duration and 0 work-set changes.** Every changed week moves only by its own hill delta; 64 tapers follow a peak
  that is smaller by exactly that delta (−1 to −3 km). Unfit-distance hill sessions 2,648 → 0. 0 new errors, 0 refusal flips.
- PEAK-IN-PEAK-PHASE +460 plans (5K, 3–5 days); every peak week drops by exactly its hill delta (Willy's 11-20 condition holds).
- **Not measured on 11-20:** that warn feeds `structuralPeakInversion` (`buildPlan.ts`), and weekly km feeds the lopsided-week
  test. **516 plans flip `volume_profile`**: 372 5K build → maintenance (the peak-week hill stated 8 km in 47 min; at 5 km
  the true peak sits below what the runner already runs), 144 10K 3-day maintenance → build (a floor-lifted 5 km hill in
  54 min becomes 6 km and the long run no longer reads as most of the week). **804 change the tile note**; the §81
  "hard sessions do not fit" note is shown on 372 fewer and 144 more plans, `INV-PLAN-WEEKDAY-OVERRUN-DECLARED` unchanged.
- `measure:fitness`: other masters median build 17.9% → 17.6%, other standard never-builds 10.0% → 10.2%; personas unchanged.
  `cohort:shape`: maintenance 56.4% → 57.0% (5K 55.7 → 59.3, 10K 52.8 → 51.4).

## Ruling — CORRECT WITH AMENDMENT

The fitness condition was a proxy for "no runner's training changes", and on that the build is clean. What moved is
three classifiers no longer reading a distance 29.5% of hill sessions could not cover. The condition is replaced by:
(1) 0 runs change, no week moves except by its own hill delta or a taper following its peak; (2) 0 new errors, 0 refusal
flips; (3) moved classifications re-baselined with that cause written. Seats: Hutchinson, Seiler, McMillan, Willy for;
Sims no objection; Blagrove silent. Willy's per-plan never-builds list was **not measured**; recorded, not blocking.

Artifacts: §40b Am. 5 (with this note) · no numeric · `INV-PLAN-EFFORT-DISTANCE-FITS-DURATION` (error).

## ⛔ SUSPENDED the same day — INSUFFICIENT EVIDENCE

Running the suite after the ruling found what the sitting had not. **(1)** The published `/plans/sub-25-5k` page fails
the gating I3 check: *"peak tops out at 36 km, below build 38 km"*. **Seiler's "accounting artefact" reading is wrong.**
The peak week was planned at 27 km and 3 of them were a hill session that cannot cover them; with the true distance the
week DELIVERS 24 and the plan genuinely peaks in build. Under option A the freed km went to an easy run; under B the
week simply shrinks, and nobody measured that. **(2)** §110 Am. 1's "smaller dose" for `avoid` runners reached real
quality minutes in only **56 of 1,074** paired cohortGrid plans (stride 37); in **101** more it only lowered a stated hill
km, which B removes; in **2** the avoid runner gets MORE. Filed separately (`HARD-AVERSE-DOSE-REACH-01`).

**What would settle it:** a prototype of B **plus re-spreading the freed km (budget − moving distance) to that week's
easy runs**, measured for: delivered peak back in the peak phase, `measure:fitness`, DELIVERED-RAMP / per-run step (the
re-spread adds real running, Willy's question), `cohort:shape`, and the nine published plans. The build stays parked.

## Prototype result (same day): there is nothing to re-spread

`fillEasyRuns` already re-derives the easy volume from what is left (`weeklyKm − placedKm`), so B's freed km already
flow to the easy runs wherever they can. Measured on all 460 plans that gain PEAK-IN-PEAK-PHASE (worktree
`proto/s9-respread`, every peak week carrying a hill session): **easy runs at §9's long-run ratio cap 184, at the
runner's own `max_weekday_mins` 276, headroom left 0.** Every one of the 516 profile flips has a 30-minute weekday cap.
So "B + re-spread" is identical to B, and the only way to keep those peaks is to break §9 (the long run is the longest
run) or the runner's stated weekday limit, or to grow the long run.

**The published `/plans/sub-25-5k-plan` page today** states week 10's hill session as 7.5 km in 47 minutes and a 39 km
peak; under B it is 5 km and 36 km, below build week 7 (38 km), with both weekday easy runs at the ratio cap (9.5 km
under a 12 km long run). The advertised peak was never deliverable. I3's gating half fails on the true shape.

**What the board must now decide:** whether B ships with the true shape declared (and the published page fixed some
other way), or the peak's shape is fixed first: size the build weeks to what the peak can deliver (lowers load), or
let the long run absorb the freed km (raises it, Willy's question).

## Final ruling (same day): CORRECT WITH AMENDMENT, ship B

The founder chose option 1 (lower the build weeks). **§40d already rejected that fix on measurement** (*"Clamp the
volume curve to what a week can hold: net negative … 636 new §1 breaches"*, recorded so it is not retried), so it is
not built. §40d is also the treatment for what B surfaced: below `PEAK_INVERSION_MATERIAL_PCT` (10%) a peak under the
plan maximum is a tolerated plateau, at or above it the plan is labelled maintenance with a note. The 516 flips and
804 notes are that rule running on true distances. The published-plan I3 check gated on any shortfall, stricter than
§40d; it now applies the same line. `/plans/sub-25-5k-plan` (5.3%) passes and shows 36 km honestly. Shipped
`4284128e`, with the re-baselines and their cause in the commit.
