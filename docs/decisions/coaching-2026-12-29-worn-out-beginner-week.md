# Coaching Board: what a worn-out beginner is offered when every run is the same (2026-12-29, EASE-TRIMS-BEGINNER-HOLD-01)

**Trigger:** the founder asked for a ruling, no build. Would amend §112 and §116 Am. 17: hard.
**Question:** a runner who logs three heavy sessions running is offered an easier week. The offer cuts the long run and the hard session. Most build-up weeks have neither, so nothing is offered. What should be?

## Evidence (288 generated half and marathon plans, 1,379 build-up weeks of equal runs; not production)

The typical run is 19 minutes. Start of the week, three versions, prototyped and removed:

| Version | Fits | What the runner gets back |
|---|---|---|
| Every run 20% shorter (§112's figure) | 1,033 weeks offered, 0 refused, 346 given nothing | 2 to 3 minutes a run, 8 to 9 a week |
| Every run 10% shorter | the same weeks | about 2 minutes a run, and applied without asking |
| **One run becomes a rest day** | **1,028 of the 1,028 weeks with three runs or more** | 17 to 19 minutes and a day off |

- The next run still to do is the one that can come out in 846 of the 1,028. In the rest a different one fits (§116's spacing rule).
- **351 weeks have only two runs.** None was tested with a run taken out. Shortening both by 20% fits all 351.
- Two days into the week a run can still come out in 872 of 1,028. Shortening is refused in none, but gives nothing where runs are at their floor.
- **The week after:** with a run taken out, the next week's longest run is no bigger a step than planned. With every run shortened it is (median 20% against 9%, no injury history).
- **A second worn-out week running:** a second run out fits 138 of 138 with no injury history, and **0 of 636 with a knee history** (§12's weekly cap on the way back up).
- **Race plans are not affected:** 0 of 3,613 weeks in 316 plans have neither a long run nor a hard session.
- Production: 20 runners with logged sessions. The three-in-a-row signal has never been met by any of them, and no such offer has ever been made. This is a gap ahead of us, not harm done.

**Limits.** Invented logs on a sampled grid. The one-run-out version was judged by the plan check, not run through the confirm and undo path. `measure:fitness` not run: generated plans do not change.

## Conflict scan

- **§112 Am. 2 rule 1 and Am. 5:** one cut a week. Kept.
- **§116 Am. 17:** *"a worn-out week of equal runs … gets no offer"* was a limit, not a ruling. Rule 2 (resume once) is what lets the block carry on. Rule 3 (second week) gains a case.
- **§116 R1 (never consecutive days):** decides which run comes out. **§12's weekly cap for knee and shin:** not relaxed.
- **§117:** walk-run sessions are never cut. Not reopened. **§112's figure (20%)** is for a long run; it does not transfer to a 19-minute one.
- **§69 / ADR-012:** a run out removes about a third of a week, so it always asks. **§1, §9, §45, §134:** untouched.

## The seats

🏃 **Hutchinson.** Three minutes off a 19-minute run is not a dose of anything. If the runner is worn out, the change has to be one they would notice.

📊 **Seiler.** No objection from this seat. Every run here is easy, so §1 does not move.

🎯 **McMillan.** "Take Thursday off." That is the whole conversation. Shaving every run still means getting changed four times.

🩹 **Willy.** Tissue recovers between runs, not during a shorter one. And no single run gets bigger the week after, which is the load I worry about. For a knee history, two weeks running, I will not lift the weekly cap: the block cannot climb back that fast.

⚕️ **Sims.** Three "wrecked" logs in a row on 19-minute easy runs is not a training-load problem. It is sleep, food, illness or life. A day off helps; the words matter as much. A runner with no cut left must still get an answer.

💪 **Blagrove.** No objection from this seat.

## Recorded disagreement

**Hutchinson against McMillan, on the two-run week.** McMillan would take a run out there too. Hutchinson: one run is not a training week, and it was not measured. Shortening stands for now, though it gives back little. What would reopen it: that measurement.

## Rulings

| | |
|---|---|
| **1. Three equal runs or more: one becomes a rest day, and the block resumes the next week, once** | 🟢 **CORRECT.** The next run still to do; if the spacing rule refuses that one, another. Always asks |
| **2. Two runs, or no run can come out: both shortened by 20%, never under the floor** | 🟢 **CORRECT**, as the fallback only |
| **3. Shortening every run as the main answer** | 🔴 **INCORRECT.** It gives back 2 to 3 minutes a run and makes the next week a bigger step |
| **4. A second worn-out week running** | 🟢 **CORRECT WITH AMENDMENT**: another rest day where it fits. With a knee or shin history the cap holds, and the runner gets the words |
| **5. A worn-out runner is always answered** | 🟢 **CORRECT**: where no change fits, words alone, as an injury skip already has (§112 Am. 5) |

## Owed with the build

1. Principle: §112 Amendment 6, and §116 Am. 17's limit amended by name.
2. Numeric: one, the fewest runs a week must hold before one may come out (3). `FATIGUE_SOFTENING_LONG_RUN_PCT` serves ruling 2.
3. Check: `lib/coaching/easeRamp.test.ts`, start of week and mid-week, first and second week, confirm and undo. Coaching time, not a stored plan, so no plan invariant (§112's own reason).
4. The words: the founder's. The change card must show a run becoming a rest day: Design Board if the card cannot already.

**SLT escalation:** none. **Not settled:** a worn-out runner in the walk-run weeks before the build-up, who is offered nothing either (1,008 such weeks in the sample, not measured); short long runs in the build-up block, still INSUFFICIENT EVIDENCE.

**Built 2026-12-30 (`5ec77607`)** as §112 Amendment 6; the founder approved the words and the card.
