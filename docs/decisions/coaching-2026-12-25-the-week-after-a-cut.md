# Coaching Board: the week after a cut (2026-12-25, EASE-TRIMS-NEXT-WEEK-01)

**Trigger:** the founder asked for the board's answer before anything is built. Would amend §112, §45, §66 and §116: hard.
**Question:** when a long run is cut, the plan's next long run can read as too big a step, so the cut is refused and the runner does the full week. This morning's
ruling lets the plan resume, once, for a worn-out runner. What about the other reasons for a cut, a second worn-out week, and complete beginners?

## Evidence (349 race plans and 96 build-up plans, generated, every third week; not production)

**Race plans, offers refused**

| Reason for the cut | Refused | If the plan resumes | If the next long run is held back until it is a fair step |
|---|---|---|---|
| Load spike | 83 of 1,277 | all pass; over +30% on the last four weeks: 38 (as planned: 35) | all pass; median 1 later week changed, up to 3; longest run up to 8.7% shorter |
| Long runs finishing short | 162 of 899 | all pass, but the runner has not been running those distances | all pass; median 1, up to 3; up to 8.7% shorter |
| Injury skip | 5 of 1,319 (another 167 leave the long run alone) | 3 of 5 pass | all pass; 1 later week; longest run unchanged |
| Worn out, second week running | 234 of 1,180 | 231 pass | all pass; median 1, up to 3; longest run unchanged |

A smaller cut in the second worn-out week fits 10% or more in 57 of 234, and nothing at all in 58.

**Build-up plans (complete beginners), refused:** worn out 180 of 196, load 216 of 234, injury 216 of 234, short long runs 125 of 125.
**Every one of these fails first because the week still states its old total distance** after the cut (`INV-PLAN-ONRAMP-DELIVERED-MATCHES`). That is a fault, not a judgement.
With the total put right and the plan resuming, all of them pass, and no next run is more than 20% over the last four weeks, the same as planned.
A second worn-out week: 12 of 12 refused; a cut of 10% or more fits all 12.

**Limits.** The hold-back prototype lowered later long runs only and checked only the step rules, so easy runs beside them were not re-held. It has no answer for build-up
weeks of equal runs (106 of 180 did not settle). `measure:fitness` ran earlier today; generated plans have not changed since, and this would not change them.

## Conflict scan

- **§45 Am. 4 / §112 Am. 2 (this morning):** resume once, worn out only; holding back was INCORRECT **as the default**. A second week was left open, and this answers it.
- **§66:** *"match the prescription to where the runner actually finishes"*. Resuming after a shortfall contradicts it.
- **§116 Am. 12, Am. 13:** the beginner's step limits. They would be read from the planned size, not loosened. **Am. 14:** the week states what it places; restored.
- **§24:** the longest run must still reach its floor. Holding back can shorten it, so the floor binds. **§124:** few later weeks move.
- **§1, §9, §134:** untouched.

## The seats

🏃 **Hutchinson.** The question is what the cut was evidence of. A spike is evidence about one week. Short long runs are evidence about the plan.

📊 **Seiler.** No objection from this seat. The easy share is unchanged.

🎯 **McMillan.** Load spike: you did a big weekend, we eased the next one, carry on. If you have not finished a long run in a month, do not hand me the next size up.

🩹 **Willy.** This is what I meant by once. Second worn-out week, the next long run waits, and it costs them one run. Same after an injury skip: nobody goes from
"something hurts" to a bigger long run than the one we just cut.

⚕️ **Sims.** Beginners are refused nine times in ten because of a sum we did not redo. They are the least likely to know they can just stop. Do that first. And two worn-out weeks
running can be under-eating, so the words that week should say to eat and sleep, not only run less.

💪 **Blagrove.** No objection from this seat.

## Recorded disagreement

**McMillan against Willy, on injury.** McMillan: many of those skips are a cold, and a cold does not need the next long run held. Willy: we cannot tell which, and the price is one
run. Willy carries it. What would reopen it: splitting injury from illness in the skip reasons.

## Rulings

| Option | |
|---|---|
| **Load spike: the plan resumes the next week, once** | 🟢 **CORRECT** |
| **Long runs finishing short: the next long run is held back to a fair step; the plan does not resume** | 🟢 **CORRECT**. Resuming is 🔴 **INCORRECT** (§66) |
| **Injury skip: the next long run is held back** | 🟢 **CORRECT** |
| **Second worn-out week running: cut again, and the next long run is held back** | 🟢 **CORRECT WITH AMENDMENT**: only until the step is fair, and never under §24's floor for the longest run |
| **Beginners in the build-up block: restate the week's distance after any change** | 🟢 **CORRECT**: a fault put right |
| **Beginners, worn out or load spike: the plan resumes, once; a second week gets the smaller cut that fits** | 🟢 **CORRECT** |
| **Beginners, injury skip or short long runs** | 🟡 **INSUFFICIENT EVIDENCE**. Needs a prototype that repeats the week, since holding one run back does not work where all runs are equal |

## Artifacts owed at build

Principle: §112 Amendment 3, §66 Amendment 2, §116 amendment. Numeric: none new; `SOFTENED_LONG_RUN_MAX_RESUMED_WEEKS` (1) and §45's own step are reused. Check: the §45 and §116
step rules read the stamp for a load spike too; a test that no eligible runner in the ruled groups is refused outright, varying days already run. A held-back long run is a change to a
later week, which no reshape makes today: the confirm screen must show it, so that part goes to the Design Board.

**SLT escalation:** none. **Not settled:** the words for a second worn-out week (`brand.md`, founder); the stated distance on race plans (`RESHAPE-WEEKLY-KM-STALE-01`).
