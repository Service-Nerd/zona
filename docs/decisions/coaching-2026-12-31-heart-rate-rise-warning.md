# Coaching Board: when a rise in heart rate is a warning (2026-12-31)

**Items:** `REFRAME-DRIFT-FAST-FINISH-01`, `HR-DRIFT-WARMUP-01` (found by the measurement). **Ruled, then built the same day (§60 Amendment 1).**
**Trigger:** soft, qualifies: §60 rule 4 and `REFRAME_RISK` change what a runner is told after a run.
**Change:** which runs the rise in heart rate (last third against first third, 15 bpm or 10%) may warn about.

## What was measured

Production, read only, 2026-12-31: every completion linked to an Apple Health run, once per run, through the live `computeHrStreamSummary`, against the plan in force. 71 runs with enough heart rate, 8 runners.

| Planned session | Runs | Rise reaches the warning | Same, first 10 minutes left out |
|---|---|---|---|
| Easy | 56 | 23 | 8 |
| Long | 9 | 3 | 2 |
| Quality | 4 | 3 | 2 |
| Race | 1 | 0 (heart rate FELL 48 bpm, and that warns too) | 0 |
| Long run with a faster finish | 0 | not measured | not measured |

- The warning is only shown when a paid runner with plenty of history writes a comment. It has been shown **once**, after a 100 km race. It said heart rate "drifted hard" when it had fallen 48 bpm.
- The same number reaches the after-run note and the limiter. At least 10 stored notes, to 3 runners, quote a rise that is under 10 bpm once the first 10 minutes are left out.
- Every easy run that would lose the warning and was rated 7 or more is still caught by its own overload flag.
- No Apple Health run carries pace splits, so a rise cannot be told apart from simply running faster.
- From the code: a planned faster finish is also flagged as overload when average heart rate passes the easy ceiling, or at effort 7.

**Limits:** two runners supply most of the runs. The 10-minute effect is measured on runs, not on outcomes.

## Conflict scan

§60 rule 4 (amended by this), §61 (the limiter reads the same number), §12 Am. 1 (a fall is never a breach; the gate ignores this), §25 and §84 (the plan prescribes the rise), §58 (a long run is not an easy day). Five-zone labels throughout.

## The seats

- 🏃 **Hutchinson:** drift means heart rate rising at a steady effort, after the body has settled. Counting the first minutes measures warming up. A rise of 23 in 56 easy runs is not a warning sign, it is a normal run.
- 📊 **Seiler:** on a session built to get harder, the first and last thirds are different efforts. The comparison has no meaning there.
- 🎯 **McMillan:** a runner who does the marathon-pace finish as asked and is told "worth checking" learns not to do it. A 7 is a fair score for that run.
- 🩹 **Willy:** agrees, on one condition: effort of 8 or more, heavy fatigue and repeated flags still warn on every session. Heart rate was never the injury signal here.
- ⚕️ **Sims:** the 15 bpm line comes from no cited cohort, male or female. Keep it for now and say so.
- 💪 **Blagrove:** no objection from this seat.

## Ruling

1. **Warning about a rise the plan asked for: INCORRECT.** The rise check does not apply to a long run planned with a faster finish (cut back or not), a quality session, a time trial or a race. Every other warning still does.
2. **Overload flag on a planned faster finish: CORRECT WITH AMENDMENT.** Average heart rate over the easy ceiling does not flag it. Effort flags it from 8, the line that already asks the plan to adjust, not 7.
3. **Warning about a fall: INCORRECT**, a defect against §12 Am. 1. Only a rise warns.
4. **Counting the first 10 minutes: INCORRECT.** On steady runs the rise is measured after them, at the one owner, so the warning, the note and the limiter agree. A run too short to measure that way makes no claim.
5. **The 15 bpm and 10% lines: INSUFFICIENT EVIDENCE to move.** Unchanged. Re-read once ruling 4 has been live for 30 or more runs from 5 or more runners.
6. **Naming aerobic fitness as the cause without pace data: INSUFFICIENT EVIDENCE.** Needs its own sitting: requiring pace would silence that line on every Apple Health run.
7. **A long run logged by hand called "an easy day": INCORRECT**, a defect against §58. With a planned faster finish, average heart rate over the easy ceiling is not judged at all.

**Dissent:** none on rulings 1 to 4. Sims would also have the note stop quoting the 15 bpm line as "severe" until it has evidence.

## Owed when built

Principle: §60 amendment, cross-referenced from §61. Numeric: one named constant for the 10 settling minutes, beside `REFRAME_RISK`. Check: this is not a plan rule, so no plan invariant; tests on the gate, the flag and the stream owner, each made to fail first.
**SLT:** none.
