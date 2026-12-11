# Design Board: `SHORT-RUNWAY-HANDLING-01`, the screen half (2026-12-11)

**Trigger:** the wizard's `race-details` step (`GeneratePlanScreen.tsx`), soft: the runner would notice. **Change:** at the race date, read back how many weeks of training the plan has, and say so early when the race is too close to build at all.

## Settled-ground scan
- `WIZARD-WEEKDAY-CONFIRM-01` (b): the date field reads its value back (*"Race day: Sunday 20 June."*), and Silvanto's amendment keeps the reason line (*"Date locks the plan length…"*) below it, order asserted. **Extended, not reversed.**
- `SHORT-RUNWAY-HANDLING-01` coaching half (today): finish goals keep §44's warn exemption; a half marathon on a short runway loses ~0 km of long run. **Binds this sitting: no verdict may claim harm in the warn band.**
- `WIZARD-ANSWERS-READBACK-01`: answers read back on the plan preview. No conflict.
- Token layer: no new token. "No red in the training UI": the block line uses the wizard's existing amber/field-note treatment.

## Evidence
- Live, read-only, `ops_events` since 2026-09-23: **`PrepTimeError` refused or held up to 11 runners** (distinct runners per reason, summed: block 1, unacknowledged warn 3, older events with no reason 7; HM 3, marathon 2, 10K 3, 5K 3). Each answered the whole wizard (~18 steps) before hearing it.
- What the step knows: **the distance only.** Goal, training age and returning status come later, so the returning +2 shift and the finish/time split cannot be applied here.
- `§44` block weeks: 5K 4, 10K 6, HM 8, marathon 10, ultras 14. Below the un-shifted block the engine refuses every runner; a returner's block is higher, never lower.
- Not measured: whether the readback number equals the "Week N of M" the plan preview shows (a lead-in week may differ). Not seen on a device.

## Seats
🧭 **Zhuo.** The problem is real and measured: up to eleven runners did eighteen steps to be told no. The fix is a fact at question two, not a verdict.
✋ **Silvanto.** One readback, two sentences, then the reason. No second bold line. The block message replaces the reason line; it does not stack under it.
🎓 **Sierra.** "14 weeks" is the number a runner learns to think in. That is the transfer. A grade on it ("tight", "ideal") is us performing.
📱 **Wroblewski.** Below the block, Continue does nothing useful, so it is disabled, and the reason sits where the thumb is. Above it, nothing is in the way.
🎪 **Collins.** Runna lists start dates as plan lengths with a reason each. That is the better screen, and we are shipping half of it. **Lost**: the coaching ruling says the warn band is not a problem for half the runners, and the step cannot tell which half.

## Recorded disagreement
Collins wanted the Runna choice list (plan lengths with reasons). Zhuo, Sierra and the coaching ruling against: it implies a "right" length the engine does not hold for finish goals, and the goal is unknown at this step. Would move him: the goal asked before the date.

## Veto
None.

## Ruling: SHIP WITH AMENDMENT
1. **Readback**, one element: *"Race day: Sunday 20 June. 14 weeks of training from Monday 15 December."* The week count comes from the engine's own owners (`nextMonday`, `weeksBetweenLocal`), **and must equal the plan's own week count**; if it cannot, the second sentence is not shown.
2. **Below §44's un-shifted block** for the chosen distance: the reason line becomes *"A marathon needs at least 10 weeks. Pick a later race, or go back for a shorter distance."* (label from `raceLabelFor`), in the field-note treatment, and Continue is disabled.
3. **Warn band: no verdict.** Time goals keep the existing acknowledgement after generation.
4. Not this sitting: the long-runway foundation question at the date step.

## Artifacts (at build)
1. Pattern: `ui-patterns.md` wizard field readback, one bullet.
2. Constant: none new; reads `PREP_TIME_THRESHOLDS` through the client door.
3. Check: a markup test that the readback names the weeks, that the block line replaces the reason, that Continue is disabled below block and enabled at block; falsified both ways.

**Does not settle:** returners below their shifted block still learn it after the wizard; whether "weeks" matches the plan preview is measured at build.
