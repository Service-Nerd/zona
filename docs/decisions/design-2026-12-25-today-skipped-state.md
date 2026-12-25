# Design Board: a skipped session on Today (2026-12-25, TODAY-SKIPPED-TENSE-01)

**Trigger:** the residual of `TODAY-DONE-STATE-01`. The founder approved the words and a now-and-proposed picture. Hard: amends § 17a.
**Tier:** unchanged (FREE).

## Settled-ground scan

- **TD-CLOSE (§ 17a), skipped row:** *"Benched. Tomorrow's still the plan."* Superseded by the founder's words, *"Skipped. Move on."*
- **TODAY-DONE-STATE-01:** *"only skipped is transparent"* kept. *Up next* extended to a skipped day; the close line is not.
- **"No red in the training UI" (`ux-principles.md`)** against § 1's red strikethrough for a skipped row: the two had never met. The principle wins.
- **LOCKED `DAY_CLOSE_LINE`:** untouched, and not shown: nothing was done.
- Token layer: no new token.

## Evidence

- Rendered at 375, before: *"12km, slowly."*, Kit's note, two zone reminders, a zone bar, the target's name struck through in red.
- After, same screen at 375 and 320: no overflow; none of those remain.
- Production (read-only): 14 skipped sessions, 7 runners, every one with a reason. *Life got busy* 7, *Injury / illness* 5, *Bad weather* 2.
- Not measured: how it reads on a phone.

**Found in code review, before shipping:** on a day with two sessions, a skipped first half took the headline from a finished second half.
A day with anything done in it now says *done*.

## The seats

🧭 **Zhuo.** Same problem as the finished day: tense. Success is that nothing on the screen still asks for the run.

✋ **Silvanto.** Same card, no ground, no tick, no lift. Absence should look quieter than presence, not damaged. The red strike goes.

🎓 **Sierra.** The next session is the useful thing after a miss. The reason they gave belongs on the card; asking and then hiding it is rude.

📱 **Wroblewski.** The whole card opens the session, where the skip can be changed. No second control here.

🎪 **Collins.** *Move on.* is ours. Nobody else in this category would say it.

## Recorded disagreement

**Sierra against Collins** on the headline when the reason is *Injury / illness* (5 of 14). She hears an instruction to an injured runner;
Collins hears permission. The words are the founder's, so it ships as approved and goes to the founder as a question.
**Answered the same day:** *"Skipped. Rest up."* for that reason (`SKIPPED-HURT-WORDS-01`).

## Ruling: SHIP

⛔ **Veto:** none. **Routing:** founder, the injury wording.

## Artifacts

Pattern: `ui-patterns.md` § 17a and § 1. Constant: `SKIPPED_HERO` (`lib/ui/doneDay.ts`). Checks: `todayDone.markup.test.ts`, mutations each seen to fail.

## Not settled

Not seen on a device. A recovery *ease* card can still sit above a settled session, finished or skipped: older than this, not touched.
*Rest up.* follows the reason alone, as the founder approved it. So it also shows on a past day, and above a lift still to do that day; whether an
injury skip should quiet that lift is a coaching question, not asked.
