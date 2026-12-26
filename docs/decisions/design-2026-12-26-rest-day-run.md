# Design Board: a run on a rest day (2026-12-26, REST-DAY-RUN-UNSEEN-01)

**Trigger:** founder: *"we need a way for the app to show that a run was done on a day where a session isn't scheduled"*. Saw a mock-up
and said yes to the board, not to a build. Hard: a new state of Today. **Tier:** FREE.

## Settled-ground scan

- **CTA-STANDARD-01 option C (founder):** a recorded run *not linked yet* is dashed. Not reversed: dashed means waiting to be linked, and
  a day with no planned run has nothing to link it to.
- **TODAY-DONE-STATE-01:** its card and *"…, done."* are reused. The tick is not (below).
- **LOG-OFFPLAN-01 (Coaching Board):** an extra run is an observation, not an intervention. **LOG-OFFPLAN-02:** the log button stays secondary.
- **DATA-DUPLICATE-RUN-01:** merging hand logs by time was refused. This asks instead.
- **"No total on Today" (Wood, permanent):** kept. Two runs are two cards.
- Token layer: no new token.

## Evidence (production, read-only, 60 days; plan days as written, moved sessions not applied)

| | |
|---|---|
| Recorded runs during a plan | 53. **12 fell on a day with no planned run, 11 of them never shown**, 6 runners, 10 days, one day with two runs |
| Hand-logged extra runs with a recorded run the same day | 6 of 11: two match exactly (3.0km, 8.5km), two read 5.0 against 5.6km, one 7.5 against 16.1km, one beside fragments |
| Order | the recorded copy arrived before the hand log in 2 of the 6, after it in 4 |
| Today after such a run | *"Do nothing. It helps."* |

The founder's own pair that day (10.8 and 10.7km) was already deleted and is not in the counts.

## The seats

🧭 **Zhuo.** The problem is an app that knows and does not say. Success: nobody hand-logs a run we already hold.

✋ **Silvanto.** The tick means a planned session was kept. This was not one. Grey rail, no tick, no session colour. No veto.

🎓 **Sierra.** Show the pulse and the pace, no praise and no telling-off. The runner knows it was a rest day.

📱 **Wroblewski.** Ask once, on the card, two equal buttons. Not a pop-up, and not when they tap *Log another run*: they are looking at the run.

🎪 **Collins.** *"So much for rest."* is the line only we would write.

## Recorded disagreement

**Collins lost.** That line passes a verdict, and the Coaching Board ruled an extra run an observation. To reopen: a Coaching Board ruling.

## Ruling: SHIP WITH AMENDMENT

1. On a day with no planned run, today or past, a recorded run replaces the rest message: *"10.8km, done."*, then the card. Two runs: *"2 runs, done."*
2. The card: *Today · 09:20*, *Extra run*, distance, *"Not on your plan. Counts toward your week."*, time, pace, heart rate. **Amended:** no tick,
   no session colour, nothing on the week strip, no effort question. A hand-typed distance keeps its label (§128). It does not open anything.
3. The button reads *Log another run*. The plan is not changed and no session is ticked off.
4. **Same run?** is asked on the card when a hand-logged extra run and a recorded run share a day and their distances agree within
   `DUPLICATE_ACTIVITY.MAX_DISTANCE_RATIO`. *Same run* keeps the recorded copy and stops counting the hand log; *Two runs* keeps both. Asked
   once, the answer is stored, and no row is deleted. Unanswered, both count, as today.

**Checks at build:** markup test for the card (no tick, no session hue, words), a test that a recorded run never leaves the rest message
standing, and the pairing rule tested on the six production shapes.

**Routing:** none. Whether an extra run should change tomorrow's session is the Coaching Board's and is not proposed.

## Not settled

Not seen on a device. An extra run on a day that also has a planned run is out of scope. How *Same run* is stored is the build's to work out.
