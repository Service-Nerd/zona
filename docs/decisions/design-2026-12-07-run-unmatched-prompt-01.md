# Design Board — RUN-UNMATCHED-PROMPT-01: tell the runner when a run could not be matched

**Date:** 2026-12-07 · **Trigger:** soft, qualifies (a new push and inbox row the runner sees and acts on)
**Change:** when the server cannot auto-link a run and a session sat that week, send one prompt that opens the
session the run most likely was, where the existing picker logs it in one tap.
**Tier:** PAID / trial (the matcher only runs for them; a free runner's run never reaches it, see Routing)

## Settled-ground scan

- `TRIGGERS-ON-RUN-ARRIVAL-01` (2026-11-21): **"One push per run, ever"** — honoured by construction: a run either
  links (link push) or does not (this prompt), never both. **"None 21:00–07:00 local, dropped not deferred"** was
  ruled for ADJUSTMENT pushes. This prompt is a different kind (see Wroblewski) and does not reuse it; recorded so
  the difference is a decision, not a drift.
- NOTIF quietness (RESHAPE-FIX-WAVE3-PHASE2): push only when the runner has something to do; otherwise inbox only.
  A run waiting to be logged is something to do. Honoured.
- `ui-patterns.md` § 27–28 NotificationBell / NotificationRow: the inbox row reuses them; a new type needs an eyebrow.
- No row on unmatched runs, the picker's entry from a push, or a "which session?" prompt. Scanned: `design-rulings.md`
  for push, notification, picker, unmatched, inbox, deep link.

## Evidence (production, read-only, 2026-11-25 → 2026-12-07)

37 runs from 8 runners. 5 auto-linked. 18 ran before their plan's first week, 11 had no plan, 2 too old to check.
**9 real misses:** 5 on a day with no session, 4 on the right day with the distance far off (9.3 vs 6 km,
7.8 vs 18.5, 8.7 vs 4.4, 7.4 vs 4.4). For **all 5** off-day runs a session sat on the same day or within the next
two days, with a distance in band. Not measured: whether a runner opens a push; delivery is not observable from
the server. Nothing seen on a device.

## Seats

**🧭 Zhuo.** The problem is real and measured: the system knows something the runner needs and says nothing. Success
condition, stated now: the share of unmatched below-threshold runs that end up linked within 48 hours, read from
`run_linked` / `run_unmatched` two weeks after release. If it does not move, the threshold goes to the Coaching Board
as the item already says.

**✋ Silvanto.** No palette or type change: it is a push and an existing row. One concern of hierarchy: the push must
open the session, not a list. Opening the inbox or Today makes the runner do the sorting. Satisfied by the deep link.

**🎓 Sierra.** Do not prompt for a run that does not belong to a session. An extra run the plan never asked for is not
a missed log, and "which session was it?" pushes the runner to file it against the wrong one. So: only when a
session is near enough and similar enough to be the plausible one. And no prompt at all for the 18 pre-plan and 11
no-plan runs: there is nothing to log against, and the no-plan runners are the activation programme's question.

**📱 Wroblewski.** Two taps: the push, then the one-tap match the session screen already offers. The target must be a
session whose picker can actually show this run, and the link pool only holds runs from up to five days BEFORE a past
session, never after it, so the target is the same day or a later one within two days. On timing: a prompt is useful
while the run is fresh. A run that syncs hours later (a morning run arriving at night) is inbox only, which also
keeps it out of the night without needing a timezone 22 of 56 runners do not have. One prompt per runner per 24
hours: two misses on one day are one decision, and the second run is in the same picker.

**🎪 Collins.** Wanted the prompt to say what did not match ("longer than Friday's 6 km"), because the honest
specific line is the one nobody else writes. **Lost:** it names a number the runner did not ask about and turns a
logging prompt into a verdict on their run before they have said how it felt. Reopens if the link rate does not move.

## Ruling — SHIP WITH AMENDMENT

| Ruling | |
|---|---|
| Prompt only on `below_threshold`, only when a planned, not-yet-completed session sits on the run's day or up to 2 days after it and the matcher gives it any reason (day, distance or duration) | 🟢 SHIP |
| Push + inbox row while the run is fresh (ended within `fresh_hours`); inbox row only after that | 🟢 SHIP WITH AMENDMENT (Wroblewski's freshness rule replaces clock-time quiet hours for this kind) |
| At most one prompt per runner per `per_runner_window_hours`, and never twice for one run | 🟢 SHIP |
| Nothing for pre-plan, no-plan or tier-gated runs | 🟢 SHIP (tier-gated routed to the SLT) |
| Name what did not match in the copy (Collins) | 🔴 LOST |

**Wording** is the founder's, approved 2026-12-07 as drafted: title *"Run saved."*, body *"Which session was it? Tap to log it."*

## Artifacts

1. Pattern — `ui-patterns.md` § 28a *The unmatched-run prompt*.
2. Constant — `UNMATCHED_PROMPT` in `lib/analysis/unmatchedPrompt.ts`.
3. Check — `lib/analysis/unmatchedPrompt.test.ts`, falsified before trusted.
4. Register row — `design-rulings.md`, 2026-12-07.

## Code review amendments (2026-12-07, same day, no new seat question)

The review found the ruling's own words were not yet what the code did. Brought into line: the target reason
excludes *effort match* (the ruling names day, distance, duration); the day is the runner's local day; a run older
than `max_age_hours` (48) gets nothing; a run already logged gets nothing; a run that links after a prompt clears it
and sends no link push, so "one push per run, ever" holds. A unique index makes "never twice for one run" a
database guarantee rather than a read-then-write.

## Routing

SLT: should a FREE runner get this prompt? Logging is free ("never gate access"), the match and read are paid.
Today a free runner's run never reaches the matcher, so they get nothing. Not ruled here.

## Not settled

Whether runners open it (no delivery measurement); how it feels on a lock screen (not seen on a device); the
threshold itself (Coaching Board, only if the rate does not move).
