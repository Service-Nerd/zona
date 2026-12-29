# Coaching Board: what a race-plan week's total means after a cut (2026-12-29, RESHAPE-WEEKLY-KM-STALE-01)

**Trigger:** the founder asked for a ruling, no build.
**Question:** an accepted change shortens runs on a race plan but leaves `weekly_km` as first planned. Should it come down, as it does in the build-up block (§116 Am. 17)?

## Evidence

141 generated race plans, every third open week, one change each; runs priced by `sessionKmSelfPaced`. Production read-only.

| Change | Weeks shortened | Mean cut | Largest | Over 1 km |
|---|---|---|---|---|
| Worn out | 526 | 12.8% | 12.8 km | 503 |
| Load | 526 | 11.0% | 10.1 km | 481 |
| Injury skip | 562 | 10.9% | 10.1 km | 517 |

- **Production: no stored week is stale from this.** 34 changes on record; the one accepted cut was undone. (71 of 717 stored weeks differ from their runs by over 1 km for other reasons, none an accepted change.)
- **The item was wrong about the screen.** The Plan screen's weekly target, the calendar and the weekly report add up the runs. The stale total sets the height of the plan arc's bar, and the
  "Biggest week" and "In total" rows when a plan is modified.
- **Lowering it refuses no change** when done where the build-up block does it (temporary edit, reverted): 0 refused of 1,719 asked, and 300 of 300 undos gave the total back.
- **It would mislead two later checks.** Extra running: in 419 of 1,614 cases a runner who ran the week as first written would be flagged as 15% over. Taper (§68), 31 plans with the week before the taper cut:

| Runner did this share of the eased plan | Taper re-sized today | If the total came down |
|---|---|---|
| 100% | 0 | 0 |
| 90% | 15 | 0 |
| 85% | 27 | 1 |
| 80% | 31 | 14 |
| 75% | 31 | 27 |

- In 14 of 1,614 cases the week's words still call it the plan's biggest week when the cut means it is not.

**Limits.** Sampled grid, invented loads. Later weeks whose long run is held back were not measured. The post-race and maintenance readers were read, not measured.

## Conflict scan

- **§68:** *"a taper is a reduction from what the body is adapted to."* The taper weeks were sized from the planned week, so the planned week is the right thing to compare with. Lowering it would weaken §68.
- **§116 Am. 17:** lowers the total in the build-up block, because that block's climb rules judge the total itself; it keeps the planned figure beside it for the extra-running check. No conflict: a different job.
- **§90 ("the runner sees the sessions"):** met, since the numbers shown add up the runs. **§121, §1, §12:** untouched.

## The seats

🏃 **Hutchinson.** The field answers "what was this week built to be?" Two checks need that answer. Tidying it would make both worse to fix a number nobody reads.

📊 **Seiler.** No effect on §1, which counts sessions.

🎯 **McMillan.** If the runner sees the right target for the week, the job is done.

🩹 **Willy.** The taper settles it. A runner cut before the taper, who then did 85% of what was left, needs the smaller taper. Lower the total and most of them lose it.

⚕️ **Sims.** Agreed on the total, not on the words. Do not tell a worn-out runner this is their biggest week when we have just shortened it.

💪 **Blagrove.** No objection from this seat.

**Recorded disagreement.** Sims would correct the words now. Hutchinson and McMillan would wait: 14 of 1,614 sampled cases, no real runner. What would move them: one real week showing it.

## Rulings

| | |
|---|---|
| **1. Lower a race-plan week's total after a cut** | 🔴 **INCORRECT.** The total stays as planned; the runs carry the cut |
| **2. Numbers shown to the runner for a week add up its runs** | 🟢 **CORRECT**, and already so |
| **3. The build-up block keeps §116 Am. 17** | 🟢 **CORRECT** |

**Owed:** nothing. No principle, numeric or check changes, because nothing is built. **SLT escalation:** none.
**Reopen if** a screen starts printing `weekly_km` for a single week, or a real shortened week is called the biggest.
