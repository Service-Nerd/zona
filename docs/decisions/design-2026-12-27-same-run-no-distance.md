# Design Board: "Same run?" when the watch has no distance (`SAME-RUN-NO-DISTANCE-01`)

2026-12-27. Soft trigger: it changes when a runner is asked. Tier: FREE. Proposal: compare the time when one side has no distance.

## Settled ground

- `REST-DAY-RUN-UNSEEN-01`: *"Same run?"* is asked when a hand log and a recorded run that day are of similar distance. Asked once, nothing deleted.
- `DATA-DUPLICATE-RUN-01`: merging by itself stays refused, and a recorded run with no distance is not folded into another.

## Evidence (production, read-only, 2026-12-27)

- The live rule was replayed on all 9 days with an off-plan hand log. It asks on 3.
- **One** of the 9 has a recorded run with no distance. The item said two; the second was not found.
- On that day the hand log is 82 min and the recorded run 31 min. **A time rule would not ask there either. It changes 0 of 9 days.**
- What that day does hold: a planned run logged by hand at 8.5km and an off-plan log of 8.5km. Two hand logs are never compared.
- 119 recorded runs (rows, copies included) have no distance, across 5 runners. None has had a distance typed in.
- Separate recorded runs on one day are often of similar length: 25 of 103 pairs were within 5% on time. Copies were not all removed, so read it as
  direction only.
- Every hand log has a time and a distance.

## Seats

**Zhuo.** The proposal answers a day we do not have. **Silvanto.** No veto; nothing visible changes. **Sierra.** A wrong *"Same run?"* costs trust: a
runner who did two half hours is asked whether they were one. **Wroblewski.** Distance separates runs; time bunches, because people run for 30 minutes.
**Collins.** Ask anyway, on any day with one of each: a question is cheaper than a wrong count.

## Recorded disagreement

Collins would ask with no comparison at all. That would have asked on the one day above, about an 82-minute log and a 31-minute run. **Collins lost.**

## Ruling: DON'T SHIP (not permanent)

Reopens on a day in production where an off-plan hand log and a recorded run with no distance are within 10% on time.

**Artifacts:** none, nothing changes. **Routing:** none.

**What this does not settle:** 9 days is few, so the case may still turn up; nothing watches for it. Whether two hand logs of one run should be asked
about was not put to the board.
