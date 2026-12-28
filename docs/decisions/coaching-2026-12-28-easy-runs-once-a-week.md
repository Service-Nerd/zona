# Coaching Board: how often one week may shorten the same easy run (2026-12-28, LOAD-EASY-TRIM-REPEATS-01)

**Trigger:** the founder asked for a ruling, no build. Would amend §112: hard.
**Question:** a long run is shortened once in a week, whichever check asks (§112 Am. 2, rule 6). Should the same hold for an easy run?

## Evidence (53 generated race plans, 602 open weeks, two checks in one week; not production)

Start of the week. "Again" means the same easy run was made shorter by both checks.

| First, then second | Second change offered | Shortens an easy run again | Applied without asking |
|---|---|---|---|
| Load, load | 301 | 301 | 138 |
| Load, injury skip | 442 | 301 | 0 |
| Load, worn out | 194 | **0** (it swaps the hard session to easy) | 0 |
| Worn out, load | 359 | 161 | 77 |
| Worn out, injury skip | 449 | 161 | 0 |
| Injury skip, load | 301 | 301 | 138 |
| Injury skip, injury skip | 418 | 326 | 0 |

- Worst case: one easy run 33% shorter, the week 30% shorter. With two load cuts: 29% and 25%.
- **Two load cuts were both applied without asking in 47 weeks. In 34 of them the week had lost more than 15%.** §69 asks the runner above 15% *"to catch death by 1000 cuts"*, but each change is measured against the week as it then stood.
- Two days into the week the picture is the same (load, load: 283).
- **With each run shortened once, no remaining offer is refused** in any pair. But an injury skip after a load cut would have nothing left to say in 180 of 442 weeks, and today it then says nothing.
- Production: one load cut ever offered, declined. No week holds two cuts.

**Corrects the backlog entry**, which said a worn-out check shortens the easy runs again after a load cut (180 of 336). It does not.

**Limits.** Easing on a sampled grid, with invented loads. The build-up block was not in it: §116 Am. 17 already stops the *same* easing twice there, not a different one. `measure:fitness` not run: generated plans do not change.

## Conflict scan

- **§112 Am. 2 rule 1 and rule 6:** once a week, any weekly trigger, written for the long run only. Extended, not contradicted.
- **§112 Am. 3 rule 3:** *"neither trigger cuts them again that week"*, for easy runs cut alone. Same principle, wider case.
- **§69:** the 15% line for asking. Weakened by today's behaviour, restored by the rule.
- **§9 Am. 2 (long at least 1.25 × easy):** may need an easy run shorter when the long run is cut second. It must still win.
- **§59:** the recovery ease on the day. It touches no easy run. **§124:** two changes a week stays the limit.
- **§21, §116 Am. 17, §1:** untouched.

## The seats

🏃 **Hutchinson.** A second reading of a ratio built from the same runs is not new evidence. One more logged run moved the number; the reason for the cut is the one we already acted on.

📊 **Seiler.** Sessions are counted, so §1 does not move. But this cut never touches the hard session. Shorten only the easy running, twice, and the week that is left is proportionally harder. That is backwards for a runner who has done too much.

🎯 **McMillan.** 46 minutes, then 39, then 33, and nobody asked. A coach says "take a bit off this week" once. If it is still too much, the next conversation is about the hard session, not another six minutes.

🩹 **Willy.** Agreed for load and tiredness. Injury is different: that *is* new evidence. I would let it take more off. At the least it must never be met with silence because a load check got there first.

⚕️ **Sims.** A runner who reports pain and gets no reply learns not to report it. The words matter more than the 15%.

💪 **Blagrove.** No objection from this seat.

## Recorded disagreement

**Willy against Hutchinson and McMillan, on an injury skip after another cut.** Willy would shorten the easy runs further. The others: the long run already is not cut again in that case, the note tells the runner to skip and rest if pain persists,
and that protects more than another 15% off a run they may not be fit to start. Willy accepts it because of ruling 2. What would reopen it: real injury skips in weeks already cut. There are none yet.

## Rulings

| | |
|---|---|
| **1. An easy run is shortened once in a week, whichever weekly check asks first** | 🟢 **CORRECT.** A run not yet shortened may still be, by the second check |
| **2. An injury skip is always answered** | 🟢 **CORRECT WITH AMENDMENT**: the injury line goes on every run still to do, strides go and hard sessions are flagged, even when nothing is left to shorten |
| **3. The long run still governs** | 🟢 **CORRECT**: when the long run is cut second, an easy run may come down again, only as far as §9's 1.25 needs |
| **4. Measuring §69's 15% against the week as planned** | ⚪ **Not needed**: with ruling 1 no easy or long run is shortened twice by silent changes. Reopen if a new silent trigger arrives |

## Owed with the build

1. Principle: §112 Amendment 5.
2. Numeric: none. The run carries the mark the long run has (`Session.trimmed`); an undo must take it off.
3. Check: `lib/coaching/easeRuns.test.ts`, every pair of checks above, start of week and mid-week. Coaching time, not a stored plan, so no plan invariant (§112's own reason).

**Reaches live plans** as they are next eased: it changes what a check offers, not the stored plan. **SLT escalation:** none.

## Built 2026-12-28

As ruled, §112 Am. 5. The build measured what the sitting had not:

- **An injury skip with no earlier cut** was unanswered in 7 of 602 race weeks and 20 of 210 build-up weeks, and refused outright in 61 of the 210. After a load cut in the build-up block it was unanswered or refused in 171 of 186. Now answered in every one: when the plan's rules refuse the cut, the words go alone. A 5K time trial still to come is warned too; it was not, in all 224 race weeks that hold one (review's sample of 253 plans).
- **No run is cut twice** in any pair, race or build-up, start of week or two days in.
- **More changes end with nothing to offer**, as intended: a second load check after a load cut offered nothing in 10 of 561 race weeks, and was refused in 2 where only a long run was left. In the build-up block a load check after an injury skip is refused more often (41 of 155, was 15 of 129): the easy runs it used to cut again were its fallback.
- The live prompt, 14 answers on invented runs with no run shortened: none claimed a cut.
- **Undoing the cut alone** would have taken the injury line off with it. The line is now a mark of its own on the run (`Session.injury_flag`), so undoing one leaves the other. Two changes that both rewrite the same run still undo in order only (`UNDO-ORDER-RUN-STAYS-CUT-01`).
- **The card counts the runs** when only some were shortened ("2 of the remaining runs trimmed 15%"). It used to say all of them.
