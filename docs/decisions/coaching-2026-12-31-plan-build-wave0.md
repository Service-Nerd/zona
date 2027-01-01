# Coaching Board: Wave 0 of how plans are built (2026-12-31)

**Scope:** the nine Wave 0 items in `coaching-plan-build-waves-2026-12-31.md`. **Trigger:** `generationConfig.ts` (hard).
**Nothing a runner is prescribed changes in this wave.**

## What was measured

112,491 generated plans: golden 2,499 (wizard-shaped), envelope 30,440, targeted 6,164, shallow 5,676, injury 23,952,
cohort 39,744, beginner marathon 3,136, slow goal 880. `trial` tier, foundation composed. Plus 48 live plans, read only.

🔴 **Three rows of the plan's first table were wrong, because the 8,482-plan sample could not reach the runners
concerned:** the half-marathon understatement is real, taper easy runs do exceed every earlier one, and the lighter-week
share does pass 60%.

## Conflict scan

§26 (its own 50% figure had no reader), §82, §99 (a session states the length its structure needs), §120 Am. 4,
§6 Am. 3, §114, §3 Am., §50, §79, ADR-022. No ruling below contradicts an amendment.

## Rulings

| Item | Ruling | Evidence |
|---|---|---|
| RACE-WEEK-LONG-RUN-GAP-01 | **CORRECT.** §26's second half gets its check: no race-week long run over 50% of the plan's longest | 0 race-week long runs in 112,491, **by calendar week** |
| LONG-RUN-HRS-SECOND-SESSION-01 | **CORRECT.** One long run a week, always priced, so the two readings cannot differ | 0 weeks with two, 0 unpriced |
| EASY-FLOOR-DECLARATION-UNREACHABLE-01 | **Reading (a): correct by construction.** The smallest wizard limit and the held length are both 30 minutes | 0 stamps; every chip × floors of 5 to 90 min |
| LR-FINISH-WITHHELD-PRICING-01 | **Already delivered.** No current race pace means a plain long run. An intermediate has a level-table pace and keeps the finish at it | 0 beginners with a finish |
| DELIVERED-TONNAGE-VS-BAND-01 | **CORRECT, no rule.** It is ADR-022's declared rounding divergence. Held at the largest gap measured | at most 3 km; over 1 km in 2.4% of weighted envelope plans |
| HR-SAVE-UNEDITED-CONFIRMS-01 | **Status quo stands** (2026-11-20). Trigger is more than 5 at risk | 1 at risk, 6 with no age |
| CHECK-FIXED-SHAPE-DISTANCE-STEP-01 | **CORRECT to fix, built 2027-01-01.** §99 already says it: the time must match the pace shown. Runners are told a new number, so the founder sees it first | golden 270 of 474 stated short, by up to 27 min |
| TAPER-EASY-LONGEST-01 | **INSUFFICIENT EVIDENCE.** Goes to Wave 5 with the other taper items | 2,174 of 30,440 envelope plans, mostly 5K beginners; 512 by over 1 km |
| LONGRUN-FIT-DELOAD-EXEMPTION-LATENT-01 | **Not latent. Goes to Wave 2** with DELOAD-LR-CUT-YIELD-01 | lighter weeks over 60%: cohort 1,488 of 97,344, golden 445 of 6,296 |

**Willy**, on tonnage: 3 km on a small week is not nothing, so the ceiling is a tripwire and not a tolerance. **McMillan**,
on the half marathon: a runner told 72 minutes for a 99-minute session finds out on the road. **Seiler, Sims, Blagrove:** no
objection from these seats.

## The half-marathon session, for the founder

`fixedShapePlan` receives the goal pace only for rows anchored on `goal`, so an `HM` row is timed at current half-marathon
pace while the card shows the goal pace. Trialled and removed: with the goal pace passed for `HM` rows too, all 474 golden
sessions land inside half a minute; 619 of 17,188 plans change, all half marathon; 0 refusals move, 0 rule firings move,
the longest run never moves, peak week moves by 1 km in 13. Golden sessions change by −4 to +27 minutes, cohort by −5 to +2.

⚠️ **A related question it does not answer:** when the goal is slower than current fitness, the reps can be slower than
the recovery jog. That is a prescription question and stays with the item.

## Found on the way

`GOLDEN-RULE-ERRORS-01`: 32 of 2,499 golden plans break one of our own error rules, and no standing check runs that set
through the engine's own gate. Filed, not ruled.

🔴 `RACE-WEEK-SEVEN-DAYS-01`: §26 says 7 days, the engine and the check read a calendar week. With the race on a Tuesday, 369 of
479 sampled plans have a long run two days before, median 89% of the longest. Filed for Wave 5, first. The 4 live plans with
one inside 6 days are all for races now past.

## What this does not settle

The grids are test runners. 48 live plans is a small fleet, and none of this was seen on a device.
