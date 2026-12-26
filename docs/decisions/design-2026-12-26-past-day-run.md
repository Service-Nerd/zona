# Design Board: a recorded run on a past planned day, and an extra run beside a planned one (2026-12-26)

`PAST-DAY-RUN-UNSEEN-01`, `EXTRA-RUN-PLANNED-DAY-01`. **Trigger:** the founder saw a mock-up of both and said yes to the board, not to a
build. Soft, qualifies: two existing cards appear in new states. **Tier:** FREE.

## Settled-ground scan

- **TODAY-UNLINKED-RUN-CARD-01:** one muted, dashed card under the planned session, no button of its own, never two cards for one run. Kept.
- **LOG-ONE-INTENTION-01:** *Log this run* is the one control. Kept.
- **REST-DAY-RUN-UNSEEN-01:** the *Extra run* card, its words, no tick. Reused unchanged. That sitting left planned days out.
- **RUN-UNMATCHED-PROMPT-01:** the 48-hour prompt. Not touched.
- **"No total on Today" (permanent).** Kept. Token layer: no new token.

## Evidence (production, read-only, 60 days, plan days as written, current links)

| | |
|---|---|
| Planned-run days with a recorded or typed run | 36. **On 18 the session was never logged**, 9 runners |
| Of those 18, the matcher offers a run | 18, 17 of them at medium confidence, so the server never links them |
| Of those 18, more than one run that day | 3 (one runner, treadmill, no distances) |
| Planned run logged and an extra run beside it | **0** |
| Planned days where Today, before that day's run, offers a run from an **earlier** day | **8 of 261**, 6 runners; **5 of the 8 already belong to another session** |

The last row is live: Today says *Not linked yet* over a run that is linked, with a time and no day. Replayed with the app's own
matcher, not seen on a device. Filed as `MATCH-LINKED-RUN-01`.

## The seats

🧭 **Zhuo.** Same card, same button, one more day. The success test: nobody types in a run we hold.

✋ **Silvanto.** Evidence sits under the session it belongs to, dashed. A run from another day must say its day. No veto.

🎓 **Sierra.** Never tell the runner a linked run is not linked. Fix that before showing the card more often.

📱 **Wroblewski.** One card while the session is open, however many runs there were. Two dashed cards is a picker, and the next screen is one.

🎪 **Collins.** *"12km, slowly."* over a Wednesday that has gone is the wrong sentence. It should ask what happened.

## Recorded disagreement

**Collins lost, for now.** The hero on a past, unlogged day still reads as an instruction. Zhuo: a real question, a different one, and
nobody has drawn it. Reopens with a mock-up.

## Ruling: SHIP WITH AMENDMENT

1. On a past day of the week whose planned run is still open, Today shows the *Not linked yet* card, and *Log this run* opens the session
   screen with that run. With no run to offer, manual entry opens as now.
2. **Amended:** a run a session already holds is never offered, on any day or screen.
3. **Amended:** a run from the day itself is offered before any other. One from another day names it: *Not linked yet · Tuesday 18:42*.
4. One card while the planned run is open.
5. Once every planned run that day is done or skipped, a run no session holds is shown as the *Extra run* card under it, with *Same run?* where
   it applies. The hero and the tick stay with the planned run. This is what the three-run days become once logged.

**Checks at build:** a linked run is never offered (falsified against the current matcher); the day is named when it differs; no extra card while
a planned run is open; markup for a past day with a run and without one.

**Routing:** none. Nothing the plan prescribes changes.

## Not settled

Not seen on a device. The hero on a past, unlogged day.

## Built 2026-12-26: three narrowings from code review

- A run from another day is offered only once that day's own planned runs are settled; until then it is that day's evidence.
- No *Extra run* card beside a planned run logged by hand or topped up with *Add a run*: the recording may be that run.
- A stray device fragment (`EXTRA_RUN_MIN`) is not a run. Production replay: runs already linked offered 5 times before, 0 after.
