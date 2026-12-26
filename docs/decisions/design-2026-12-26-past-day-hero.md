# Design Board: the hero on a past day never logged (`PAST-DAY-HERO-TENSE-01`)

2026-12-26. Hard trigger: a new hero state on Today. Tier: FREE. Founder saw the mock-up first and sent it here.

## Settled ground

- `TODAY-DONE-STATE-01`, `TODAY-SKIPPED-TENSE-01`: a settled session stops being an instruction. This is the third case.
- `RUN-ACTIONBAR-GROUND-01`: skipping is not a peer of logging. `LOG-ONE-INTENTION-01`: one log button. The hero does not shrink.
- `FIRSTRUN-MARATHON-01`: `MissedSessionSheet` already asks about the first open past day when the app opens, with four reasons.
- `PAST-DAY-RUN-UNSEEN-01`: Collins lost this question for want of a drawing. This is the drawing.

## Evidence

- Production, read-only, last 60 days: 327 of 361 past planned run days hold no answer (20 runners). In finished weeks where the runner did
  anything at all: **62 of 86** (13 runners).
- Browser: at 320px *"Wednesday."* at the hero size is 320px wide in 288. *"Did you run?"* fits one line at 375 and wraps to two at 320.
- Not seen on a device.

## Seats

**Zhuo.** A real problem, now drawn. **Silvanto.** No veto; the hero keeps its size, the day name shortens. **Sierra.** *"You ran."* has to be
true of that day. **Wroblewski.** Reuse the reasons sheet; do not build a second way to skip. **Collins.** Won the hero. Lost the card: he wanted
it marked as past; Zhuo: it is still what was planned, and the hero has said which day.

## Ruling: SHIP WITH AMENDMENT

1. A past day whose planned run is open: the hero is the day, then *"Did you run?"*
2. **Amended:** *"You ran."* only when the run offered is from that day. A run from another day leaves the question standing.
3. *I didn't run*, a quiet button under *Log this run*, when no run from that day is offered. **Amended:** it opens the existing reasons sheet
   without *I actually ran it*. Nothing is saved until a reason is tapped.
4. *"Hold the zone."* goes on these days.
5. **Amended:** under 360px the day name is short (*"Wed."*). The hero does not shrink.
6. **Amended:** a strength or cross-training day never says *run*: *"Did you do it?"*

**Checks at build:** no instruction hero on a past open day, for every session type; *"You ran."* never over another day's run; the reasons sheet
has one owner; nothing saved before a reason.

**Routing:** none. A skip takes the path it takes today, so nothing new is prescribed.

## Not settled

The sheet on opening says *"Missed session"* even when we hold a run from that day (`MISSED-SHEET-HAS-RUN-01`). Not seen on a device.

## Built 2026-12-26: narrowings from code review

- The question and the quiet button wait until the runs and the log are read. A failed read is not an empty one.
- The other half of a double that is already answered asks *"Did you do it?"* / *"I didn't do it"*.
- A race whose result is held says *"You ran."*
- A skip that does not save says so beside the button, or on whichever day is showing.
