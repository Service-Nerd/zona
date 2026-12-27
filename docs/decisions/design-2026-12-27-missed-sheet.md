# Design Board: the sheet that opens with the app (`MISSED-SHEET-HAS-RUN-01`)

2026-12-27. Hard trigger: a new state of a shared sheet. Tier: FREE. Founder saw the mock-up first and sent it here.

## Settled ground

- `PAST-DAY-HERO-TENSE-01`: a past open day asks. *"You ran."* only over a run from that day, and nothing is asked until the runs and the log are read.
- `FIRSTRUN-MARATHON-01`: the sheet asks and claims no shift. The four reasons stay, because they are what triggers the adjustment.
- `LOG-ONE-INTENTION-01`: one button for "I ran". `RUN-ACTIONBAR-GROUND-01`: skipping is not a peer of logging.
- `PAST-DAY-RUN-UNSEEN-01`: one run card while the planned run is open. A list is a picker.

## Evidence

- Production, read-only (2026-12-26): 20 past open run days in 60 had a run recorded that day.
- Production, read-only (2026-12-27): 38 skipped sessions, 11 runners. 30 carry one of the four reasons.
- Code: the sheet is raised on every load while the day is open. Closing it is not remembered, so it is asked again next time.
- Mock-up at 390px with the real card and buttons. Not measured at 320px. Not seen on a device.

## Seats

**Zhuo.** We say "missed" about something we do not know. That is a decision, not a preference. **Silvanto.** No veto; card, type and buttons are ours
already. **Sierra.** Lead with the run they did. **Wroblewski.** Closing is not an answer: the sheet comes back next time. If that is not the run,
there has to be a way to say so. And a sheet that waits for data must not land under a moving thumb. **Collins.** Drop the sheet; Today asks now.

## Recorded disagreement

Collins: two places ask the same question. Zhuo: Today asks only when the runner taps the day, and the sheet is what brings it to them. **Collins
lost.** What would reopen it: Today showing an open past day without a tap.

## Ruling: SHIP WITH AMENDMENT

1. A run from that day is held: *"Monday. You ran."*, the run's card, *Log this run*. No reasons.
2. **Amended:** under it, a quiet *Not this one*. It turns the sheet into the question in 3, worded *"Did you do it?"* It saves nothing.
3. No run from that day: *"Monday. Did you run?"*, *Log this run* first, then *"If not, what got in the way?"* and the same four reasons.
4. Strength and cross-training: *"Did you do it?"*, with the button Today shows for that session.
5. *"Missed"* goes from the sheet, its spoken name included.
6. **Amended:** the sheet waits until the runs and the log are read. If by then the runner has tapped anything or left Today, it does not open this time.
7. The sheet opened by *I didn't run* does not change.

**Checks at build:** never "missed"; *"You ran."* never over another day's run; the same matcher as Today, not a second one; no reasons beside a held
run; *Not this one* writes nothing; not raised before the reads, after a tap, or off Today; fits 320px.

**Artifacts at build:** pattern in `ui-patterns.md` § 17a; strings beside `PAST_HERO` in `lib/ui/doneDay.ts`; tests as above, each made to go red.

**Routing:** none. A skip takes the path it takes today.

## Not settled

How often runners close the sheet: not recorded. Whether it should stop asking after a few closes. Not seen on a device.

## Built 2026-12-27: what changed on the way

- **The planned distance is left out.** The mock-up said *"The plan had an easy run, 12km."* `FIRSTRUN-MARATHON-01` rules out reciting what was not done,
  and this sitting's scan missed it. It says *"Planned: Easy run."*
- It also waits for the phone's own sync, up to 8 seconds, or it would ask about a run seconds from arriving.
- *Not this one* is final for that sheet. *Log this run* then opens the session with no match offered; its picker lists every run.
- A strength day's button says *"Log it"*.
- A distance the runner typed is marked and gives no pace.
- If the run is linked elsewhere while the sheet shows it, *I didn't do it* takes the quiet button's place. The reasons wait for that tap, and a double
  tap is ignored.
- A race whose result is held is not asked about. If the session gets answered while the sheet is up, the sheet closes.
- The grey line is 14px, on the type scale; it was 13px. That includes the sheet *I didn't run* opens.
