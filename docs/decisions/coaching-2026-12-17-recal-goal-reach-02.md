# Coaching Board — `RECAL-GOAL-REACH-02`, 2026-12-17

**Input.** The founder asked whether their marathon pace adjusts as the plan progresses and they improve, then said
*"Yes"* to fixing it. This reopens `RECAL-GOAL-REACH-01`, which the founder closed on 2026-11-20 as blocked on data
(no plan had ever been recalibrated). The chair re-scoped it as a corpus question, as that sitting's note allowed.

**Question.** When a confirmed time trial moves a runner across §120 Am. 2's 5% line, what does the forward plan train at?

## Measured

Founder's London plan (4:00 goal, dateless 10K 53:00, anchor 36.2, gap 5.2%), trial at week 4, applied from week 5:

| 5K trial | new anchor | gap | before this item | after `RECAL-MP-SEGMENT-01` |
|---|---|---|---|---|
| 26:30 (slower) | 34.7 | 8.4% | MP finish stuck at 5:49–6:11, note says 5% | finish 6:02–6:24, record re-stated, note says 8% |
| 25:30 | 36.3 | 5.1% | unchanged | record re-stated (band identical) |
| 25:20 / 25:00 / 24:30 (fitter) | 36.6–38.1 | 4.4 / 3.2 / 1.3% | unchanged | **unchanged, pending this board** |

A corpus of 96 benchmarked HM/MAR time-target plans × 4 trials (±2%, ±4% VDOT), 384 recalibrations:

- **Improvement:** withheld → inside the line on 2–8 of 24 per cell (more at +4%).
- **Decline:** goal-paced → past the line on 8 of 24 at −2% and 14–16 of 24 at −4%. Those runners keep goal-pace work the
  line now forbids. This is the larger and the safety-relevant direction.

A twin generated inside the line (same runner, 5K 25:00) differs from the recalibrated plan on **six Thursday sessions**
(weeks 9, 11–14, 16 become marathon-pace work), the MP finishes (goal 5:41) and the race opening (goal pace). Load:
weekly km within ±1, peak long runs 1 km shorter, the swapped sessions 42 min against 52–59 min.

Option B (move only the finishes and the race opening to goal pace) was **built and measured**: it adds
`INV-PLAN-RACE-SPECIFIC-EXPOSURE` (weeks 9, 12, 14) and `INV-PLAN-PEAK-RACE-SPECIFIC-REACHED` errors, because a plan
inside the line must carry goal-paced quality (§22, §104).

**The plan already promises this.** The withheld plan's note says *"A fresh 5K time trial resets them."*
(`GOALPACE-GAP-LEVER-COPY-01`). Until today a trial reset nothing in the MP finish, and inside the line it still doesn't.

## Conflict scan

§120 Am. 2 (the line; its "recalibration does not re-decide the withholding" carve-out), §125 clause 2 (every pace
re-derived), §125 Am. 2 (re-derives, never re-selects), §125 Am. 3 (distance veto), §125 Am. 5 (no growth in minutes),
§80 Am. 2 (race opening follows the trial, never faster than goal), §22 and §104 (goal-paced quality inside the line).

## Seats

🏃 **Hutchinson (chair).** The plan tells the runner a trial resets it, so a reset that does nothing is a false
statement, not a conservative one. But a 5K predicting a marathon is the weakest bridge Daniels has. The tolerance
band stops one trial at the line from flipping the plan, and no surface may say the runner will now run the goal.

📊 **Seiler.** Session count is unchanged under every option. MP work for this runner sits in Zonna Z3, the same zone
as the withheld finish. No distribution objection.

🎯 **McMillan.** I wrote the re-selection ban. It exists because the engine would have to guess which variant built a
session, not because a coach would never add marathon-pace work once the goal is real. They would. B on its own
is worse than A: it tells the runner goal pace is in play while leaving the Thursdays as they were, and the plan's own
checks call that broken. Bring me the transplant: the twin's sessions, taken from a fresh generation, which guesses
nothing.

🩹 **Willy (binding).** Decline is the direction that hurts people: a runner who tests slower, often after illness,
keeps sessions faster than the line allows. It is the bigger cohort in your own corpus. Whatever ships for
improvement ships for decline in the same sitting or before it. And a transplant must never add minutes to a session
(§125 Am. 5's principle).

⚕️ **Sims.** Supports the tolerance band: one trial in heat or on a bad day should not toggle a plan. No objection.

💪 **Blagrove.** Silent.

## Ruling

1. **Still past the line: CORRECT, exempt as a defect fix (`RECAL-MP-SEGMENT-01`).** Re-derive the MP/HM finish,
   re-state the decision record at the new VDOT with `from_week`, and re-state the gap in the note. This restores §125
   clause 2 and the note's own promise. It reverses no decision.
2. **Option B (finishes and race opening only): INCORRECT. A veto.** It breaches §22/§104 and claims goal-pace
   training the plan doesn't deliver.
3. **Option C as specified (re-select in place): INCORRECT.** §125 Am. 2 stands.
4. **Transplant from a fresh generation, both directions: INSUFFICIENT EVIDENCE.** Before the next sitting, bring:
   minutes per swapped session (never more, Willy), the delivered-ramp and step invariants on the corpus, and the
   decline direction measured to the same standard. That is `RECAL-GOAL-REACH-02` (open) and
   `RECAL-GOAL-REACH-DECLINE-01`.
5. **Option D (prompt a regenerate):** not ruled. It costs the runner their calendar and history, which is the SLT's
   and the Design Board's question.

## Artifacts (for ruling 1)

- **Principle:** §125 note under clause 2 (the finish is a pace and is re-derived); §120 Am. 2's carve-out narrowed.
- **Numeric:** none new. `GOAL_PACE_MAX_STRETCH_PCT` reused, as generation reads it (gap > 5%).
  `RECALIBRATION_SCOPE` gains `long_run_segment_fields` and the meta fields `goal_pace_reach`, `goal_pace_withheld`,
  `difficulty_note`. ⚠️ **Built without the tolerance band** Hutchinson and Sims supported: code review found that
  re-recording at a gap of 4.5–5% would write a withholding no generation makes. The band governs a FLIP, and nothing
  flips in ruling 1, so it belongs to the transplant (ruling 4).
- **Invariant:** `INV-PLAN-GOAL-PACE-REACHABLE`, unchanged. Its reserved `from_week` gains its first producer, so the
  finishes after a trial are judged at the VDOT they were priced at.

## What this does not prove

That a runner who improves inside the line gets goal-pace work. They don't yet, and the note still promises a reset.
No recalibration has been applied in production (`meta.recalibrations_applied` was empty on every plan at 2026-11-20).
