# Coaching Board — `RECAL-GOAL-REACH-02` and `RECAL-GOAL-REACH-DECLINE-01`, 2026-12-19

**Input.** Founder instruction: *"Do coaching board"*, on the item the 2026-12-17 sitting left at INSUFFICIENT
EVIDENCE (`coaching-2026-12-17-recal-goal-reach-02.md`, ruling 4). That sitting owed: minutes per swapped session
(never more, Willy, binding), the delivered-ramp and step invariants on a corpus, and the decline direction measured
to the same standard.

**Question.** When a confirmed time trial moves a runner across §120 Am. 2's 5% line, can the forward plan be
corrected in place, and how?

## Measured (all in memory, nothing written)

Corpus: 192 benchmarked time-target plans (HM and marathon × four 10K benchmarks × goal gaps −2…10% × 4/5 days ×
intermediate/experienced), trials at ±2% and ±4% VDOT, applied from week 5 and from week 9: 1,536 recalibrations. A
**flip** is a recalibrated plan whose withholding differs from a fresh generation on the trial (the twin).
Scripts: `scripts/board-evidence-recal-goal-reach-02-transplant.mts`, `scripts/board-evidence-recal-goal-reach-02-decline.mts`.

| | improve, from wk 5 | improve, from wk 9 | decline, wk 5 | decline, wk 9 |
|---|---|---|---|---|
| flips / recalibrations | 108 / 384 | 108 / 384 | 32 / 384 | 32 / 384 |

⚠️ On this grid improvement flips more often than decline; the 12-17 corpus found the reverse. The grids differ in
where their goals sit against the line, so neither ratio is a population rate.

**A. Whole transplant** (the twin's forward quality sessions, §25 finishes and race session, swapped whole):

| | improve wk 5 | improve wk 9 | decline wk 5 | decline wk 9 |
|---|---|---|---|---|
| sessions swapped | 1,130 | 898 | 261 | 238 |
| **longer than the session replaced** | **329 (29%), up to +45 min** | 288 (32%), up to +42 | 114 (44%), up to +20 | 107 (45%), up to +20 |
| long-run finishes whose distance differs | 97 | 91 | 18 | 18 |
| plans with a new ramp/step finding | 35 of 108 (`DELIVERED-RAMP`) | 35 | 0 | 0 |
| other new errors | `LR-PROGRESSION-CAP` 21, `STRIDES-PRESENT` 14, `QUALITY-EXPECTED` 11 | **`RACE-SPECIFIC-EXPOSURE` 52** (weeks before the trial cannot become goal-paced) | race-day opening, peak placement | same |

**B. Capped transplant** (swap only when the twin's session is not longer; long-run distance kept, only the finish
pace moves): improvement keeps 284 of 1,130 sessions unswapped, and **`RACE-SPECIFIC-EXPOSURE` fires 109 times
(wk 5) and 152 (wk 9)**: 100 of 108 plans carry a new error. A plan inside the line with only some goal-paced quality
is the half-state §22/§104 forbid.

**C. Decline, in place** (no session swapped: §25 finishes re-priced at the runner's own band): 140 finishes
re-priced, **0 minutes changed, 0 sessions swapped**, and every one of 64 plans still fails
`INV-PLAN-GOAL-PACE-REACHABLE` on *"still rehearses goal pace: race-pace session"*. Under a withholding, §120 Am. 2
forbids any `stimulus: 'race_pace'` session at any pace. With those sessions also re-priced at the runner's own band
and that clause set aside (AMEND=1), the remaining findings were header, step and anchor coherence, which the script
broke by substituting pace strings rather than pricing through the owner. **Not measured clean.** The race session of a
goal-paced plan carries no `race_opening_pace`, so one has to be written (§80 Am. 2), which this script did not do.

## Conflict scan

§120 Am. 2 (no race-pace session under a withholding; the recalibration carve-out), §125 clause 2 (every pace
re-derived), §125 Am. 2 (re-derives, never re-selects), §125 Am. 3 (distance veto), §125 Am. 5 (no growth in minutes),
§22 and §104 (goal-paced quality inside the line), §80 Am. 2 (race opening follows the trial, never faster than goal),
§25 (MP finish).

## Seats

🏃 **Hutchinson (chair).** We asked for the transplant to be measured and it has been. Whole, it adds up to 45 minutes
to a session; capped, it leaves the plan half goal-paced, which our own checks call broken. Neither is a correction.
The note that says *"A fresh 5K time trial resets them"* is still false for the runner who improves, and that is the
part a runner reads.

📊 **Seiler.** Decline in place swaps nothing, so session count and distribution are unchanged. No objection.

🎯 **McMillan.** A marathon-pace session at the runner's own marathon pace is what I would prescribe to someone who
tested slower. The ban on race-pace sessions under a withholding was written for a plan that never had them; a plan
that earned them and then tested slower should keep the session and lose the pace. For the runner who improves, a
coach writes a new block from here. That is a regenerate, not a patch.

🩹 **Willy (binding).** The whole transplant breaks my condition outright: +45 minutes. The capped one meets it and
fails §104. Decline in place makes every session slower and no session longer, which is the direction I asked to ship
first. I hold the condition: decline ships before any improvement remedy.

⚕️ **Sims.** For decline, a slower trial is often illness or heat, and I said one bad day should not flip a plan. But
the flip here only slows sessions down, and slowing a runner who tested slower costs little if the trial was
unlucky. I would not hold the safety direction behind a tolerance band.

💪 **Blagrove.** Silent.

## Recorded disagreements

Sims and Willy both accept no tolerance band on decline; Sims's band from 12-17 stands for any future improvement
remedy. McMillan would reopen §125 Am. 2 for improvement if the regenerate route is refused by the SLT; the chair did
not take that up.

## Ruling

1. **Transplant, whole: INCORRECT, a veto.** It adds up to 45 minutes to a session (§125 Am. 5's principle, Willy).
2. **Transplant, capped: INCORRECT, a veto.** It leaves a plan inside the line half goal-paced (§22, §104).
3. **Decline, in place: CORRECT WITH AMENDMENT.** When a confirmed trial puts a goal-paced runner past the line
   (gap > 5%, the generation rule, no band), every forward §25 finish and every forward race-pace session is re-priced
   at the runner's own band, priced through the owner. Race day gains an opening at the runner's own race pace
   (§80 Am. 2). The decision is recorded with `from_week`, and the gap sentence is stated. No session is swapped, no
   distance and no minutes change. **§120 Am. 2 amended:** under a withholding a trial applied (`from_week`), a
   race-pace session priced at the runner's own band is allowed. Generation is unchanged. **Ships only when the corpus
   above re-measures with zero new gate findings.**
4. **Improvement: no in-place remedy is correct.** The plan must stop promising a reset that does not happen. **The
   meaning:** a trial re-prices the plan; a runner who moves inside the line gets goal-pace work by rebuilding the
   plan from the trial. **The words are the founder's.**
5. **Rebuild from the trial (option D):** routed to the SLT (it costs the runner their history; free or paid) and the
   Design Board (how it is offered).

## Artifacts (ruling 3, land with the build in one commit)

- **Principle:** §120 Am. 2, a clause for a trial-applied withholding.
- **Numeric:** none new; `GOAL_PACE_MAX_STRETCH_PCT` reused.
- **Invariant:** `INV-PLAN-GOAL-PACE-REACHABLE` amended: a `race_pace` session at or after `from_week` passes when
  priced at the band the record's VDOT gives.

## What this does not prove

That ruling 3 can be built clean: the in-place simulation was not. That improvement and decline rates on this grid
describe real runners. No recalibration has been applied in production.
