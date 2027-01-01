# Coaching Board, 2027-01-01: Wave 1, who the runner is

**Status:** ruling only. Nothing built. Founder approved the preparation the same day.
**Seats:** Hutchinson (chair), Seiler, McMillan, Willy, Sims. Blagrove silent (no strength effect).
**Evidence:** the engine at `38800ac6`; 48 stored plans and 757 activities, read only. Throwaway scripts, not kept.

## 1. `BEGINNER-BENCHMARKED-ANCHOR-01`: CORRECT as it stands, no change. Closed

**Question.** Should a beginner with a race time lose the heart-rate band worked out from their threshold pace (ADR-026)?

**Conflict scan.** §84 Am. 1 and Am. 4, §24b (segments in long runs, a load rule, not touched), ADR-026's beginner
exclusion, `INV-PLAN-HR-MATCHES-PACE`.

**Measured.**
- Live: the item said 16 of 48, which counted every plan with a beginner volume level and a race time. Plans built at
  beginner intensity that carry a Zone 4 threshold band: **2**.
- The band hardly depends on fitness: max 190, resting 62 gives 165 to 172 bpm at VDOT 28 and 166 to 173 at VDOT 41.
- The alternative band (152 to 164) does not overlap it from VDOT 25 up (they touch at 20), so the card would pair a pace with a heart rate
  the runner cannot hold at that pace.
- One of the two runners has logged a run at threshold pace: 5:51 /km at 168 bpm, prescribed 5:42 to 5:59 and 165 to 173.
  **One run, one runner.**

**Seats.** Hutchinson: the pace is from their own race, so the heart rate must describe that pace. Seiler: same fraction of
their own maximum as anyone's threshold. Willy: the dose is a separate rule and does not move. Sims: the conversion is
male-derived (ADR-026 §6), true for every level, not a beginner reason. McMillan: no objection.

**Ruling.** ADR-026's exclusion covers only a beginner with no race time (§84 Am. 4, unchanged).

## 2. `BEGINNER-BY-VOLUME-ALONE-01`: premise false. Closed

**Measured.** In `cohortGrid`, all 9,216 runners with 2+ years of training who get the beginner level **declared beginner**.
With no declaration the same runners resolve to intermediate (6,912) or experienced (2,304), never beginner: §79's
training-age lift, built 2026-08-31. The 288 plans were those declared runners. Live: two long-trained runners hold
beginner plans, both built before that lift (May and July 2026); **0 since**.

**Seats.** McMillan withdraws the objection: the app recommends intermediate and the runner chose down. Willy: a runner
asking for less is believed (§79). Others: no objection.

## 3. `PACE-GUIDE-PROVENANCE-01`: CORRECT WITH AMENDMENT. Built 2027-01-01 (§136)

**Question.** What supports the paces given to a runner with no race time?

**Conflict scan.** §10 (interval pace is raw, never discounted), §83 Am. (goal-pace zone reads the T/I midpoint), §84 Am. 3
(heart rate already comes from this table's implied fitness), §85 (CV pace derived from the same row), §116 Am. 15
(base-build easy pace, unchanged), §120 Am. 4 (uses CV, unchanged).

**Measured.**

| Level | Easy | Threshold | Interval | Implied VDOT |
|---|---|---|---|---|
| Beginner | 72% of VO2max | 85% | **104%** | 27.6 |
| Intermediate | 67% | 85% | **108%** | 35.4 |
| Experienced | 65% | 86% | **111%** | 42.1 |

- The engine's own range is easy 59 to 74, threshold 83 to 88, interval **95 to 100**.
- Easy and threshold agree with real race results at the same weekly volume: beginner median VDOT 30.9 (n = 9, range 16 to
  48), intermediate 36.5 (n = 13, range 28 to 42). Experienced: **no runner to check against**.
- Interval is too fast: intermediate 4:30 to 5:00 /km where the same row's fitness gives 5:04 to 5:17; experienced 3:50 to
  4:20 against 4:24 to 4:36; beginner 5:30 to 6:30 against 6:11 to 6:26.
- Reach: 421 of 532 sampled 5K and 10K plans with no race time at intermediate or experienced level (79%); 0 half or
  marathon plans. Live: one such plan, its race already run (26 November).

**Seats.** Hutchinson: nobody holds 108% for kilometre reps; the last reps fail and the runner thinks it is them. Seiler: that
is a different session from the one on the label. Willy: faster than intended is the calf and Achilles risk, in the runner we
know least about. Sims: volume reads women low, so their paces are likely slow rather than fast; re-read by sex if ever held.
**McMillan dissents in part:** 400 m reps can run quicker than this. The chair: a runner with a race time gets the same pace
for 400 m reps, and the two must match.

**Ruling.**
1. Easy and threshold values ratified unchanged. They move to `GENERATION_CONFIG` with a principle stating where they came
   from and that the experienced row is unchecked.
2. Interval pace is **derived** from the row's own implied fitness, as CV already is. Never a hand-typed column.
3. Conditions: reps in distance re-timed at the new pace and still inside the VO2max dose cap; §83's midpoint and
   `goal_beyond_measured_fitness` re-measured, since both read interval pace; runners with a race time byte-identical.
4. Willy's n of 30 re-read (§116 Am. 15) stands for the whole table.

**Artifacts owed with the build:** a new principle section, the config table, and a check that every pace on a no-benchmark
plan sits inside its own anchor's range.

### Built 2027-01-01, and what the founder accepted

The same hard minutes at a slower pace cover 0.5 to 1 km less. No fix inside the rules: in 799 of 950 shortened weeks every
easy run is already at §9's share of the long run or the runner's weekday limit. Full scorecard, before and after:

| Worse | Before | After |
|---|---|---|
| Plans that barely build (never-builds objection) | 1,069 | 1,082 |
| Masters plans that never build | 14.9% | 15.3% |
| Weekly distance never changes | 3 | 4 |
| Lighter weeks that are barely lighter | 4,859 | 4,865 |
| First taper week at or above the last peak week | 189 | 205 |
| Hard weekday sessions past the time limit (stride 53) | 169 | 175 |
| 5K plans that hold volume rather than build | 56.3% | 56.8% |

| Better | Before | After |
|---|---|---|
| Hard session longer than the long run | 521 | 484 |
| Hard session over 35% of the week | 587 | 556 |
| Loading-week jumps of 30% or more | 1,574 | 1,569 |

**Conditions met.** 0 of 6,632 plans with a race time changed. Reps were re-timed by the planner and no gate rule fires. The
goal-beyond-fitness flag rises 864 to 1,560 of 12,780, and only 3 shown notes change; its 504 new intermediate flags match the
same runners given a race time. Sweep 0 new; 190 invariants.

**Not checked.** Experienced runners against a matched race time.

## The two items already ruled

- `WIZARD-PAID-INPUTS-TIER-01`: mock-ups drawn from the real screens with the decided words. Not built.
- `INJURY-RECENCY-01`: mock-up drawn. 📐 Re-measured at `38800ac6`, because back's limit moved to 135 minutes on 2026-12-10.
  Marathon, longest run with the injury and with it lifted: back 16.5 to 25.5 km (beginner, 20 km a week), 19 to 29.5
  (intermediate); plantar fasciitis 15 to 25.5 and 17 to 29.5. Half marathon, plantar only: up to 1 km. The label names the injury
  ("Back: when did it last flare up?") because both can show at once.
- `HR-MAX-SOURCE-01`: records only, no ruling needed.

## Does not settle

Whether the easy pace suits any one runner: measured fitness inside one level spans 16 to 48. A race or time trial is
the fix, not a better table.
