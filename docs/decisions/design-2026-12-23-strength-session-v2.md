# Design Board: the open strength session (2026-12-23, STRENGTH-SESSION-V2-01)

**Trigger:** founder, with a screenshot of their own *Full body · Wed · Week 1*: *"I don't like how the ctas float above like
that. Also how the session looks. It should be consistent with the running sessions but noticeably different so we can tell
the difference."* Hard: an existing screen redrawn and a new shared component (`SessionHeader`). **Tier:** PAID (unchanged).
**Mockups:** `mockups-2026-12-23-strength-session.html`, shown to the founder first: *"Yes love it"*.

## Settled-ground scan

- **STRENGTH-GUIDED-DEVICE-01 (2026-11-04), the bar pins.** Kept. Its offset was wrong and `ui-patterns.md` taught it.
- **STRENGTH-SESSION-PARTS-01 (2026-10-28), Collins lost: the round count is not the overview's headline.** Amended. The run
  screen's own repeat bar (*"6× ROUNDS OF"*) is the precedent it did not weigh.
- **STRENGTH-SESSION-TOP-01 (2026-10-29), the note at the bottom.** Kept.
- **SESSION-SCREEN-V2-01 (2026-12-10), wash and mark on the session header.** Ruled for all eight hues, strength included;
  built in `SessionScreen` only. This finishes it.
- **ICON-RULE-01 / STRENGTH-PLAN-GLYPH-01.** Untouched: the dumbbell is the header's mark, not an icon beside a label.
- **A8, nothing cut.** Every fact on the old screen is on the new one.
- Token layer: no new token. `--session-wash-pct`, `--session-mark-opacity`, `--s-strength`.

## Evidence

- **The founder's screenshot, 920 px over 402 pt.** Bar ground ends at 681 pt, the nav starts at 792: **111 pt of session
  under the buttons**. The bar is 232 pt, 27% of the screen. The scroller pads by the nav height and the bar added it again.
- **The real component in a frame with the app's scroller and nav, 402 × 820.** Bar 656 to 722, nav 738, at the top, middle
  and end of the scroll; ground continuous to the foot. Bar height 232 → 66 pt.
- **`--s-strength` as text on `--card` clears 4.5:1** (asserted in `accentText.test.ts`), so the headline and the round count
  take the hue: the run zone label's role. Every other small text on the card is ink.
- Seen at 320 and 402 wide, with an opened row, logged, not yet loggable, and a mobility session shorter than the screen.
- Not measured: a phone.

## The seats

🧭 **Zhuo.** Two problems, one brief. The float is a defect. The look is a ruling that was built for runs and stopped there.
Success: a runner who opened a run yesterday knows where to look, and knows within a glance that today is not a run.

✋ **Silvanto.** Same frame, same type, same card. The differences are only where the thing is different. The bracket is
better than a glyph and a sentence between every pair. No veto: no palette or type regression.

🎓 **Sierra.** *"Leave 2 in the tank"* teaches; *"Effort: 2 in the tank"* in a tile reported. I do not like folding the
warm-up: hidden reads as optional. I accept it because the line says how much there is and Start session walks it.

📱 **Wroblewski.** One row, two buttons, both over 44 pt. Skip should not sit under the thumb that wants Start. At 320 the
second button wrapped to two lines; it does not now.

🎪 **Collins.** I lost the round count in October and I am taking it back. The rings are our zones. A lift has no zone, so
putting the rings on it is decoration. The dumbbell is the honest mark.

## Recorded disagreement

**Sierra** on the folded warm-up. What would move the room: runners starting the guided session at Part 1.

## Ruling: SHIP

1. **The bar pins at `bottom: 0`**, with its ground painted down over the nav's reserve. One row on the day: *Start session*
   · *Log as done*. *Skip this session* ends the page.
2. **`SessionHeader`** is one component for a run and a lift. Mark: `rings` for runs, `dumbbell` for strength.
3. **One card for the tiles**: effort headline, one mark per round by part, duration, shape line.
4. **A part leads with its count** (*4× back to back, then rest 1:30 min*); a superset is a bracket. *"then straight into"*
   stays on the guided page.
5. **Warm-up and cool-down fold to a line.** A mobility session's one part is the session and never folds.

⛔ **Veto:** none. **Routing:** none. No prescription, claim, tier or price changes.

## Artifacts

Pattern `ui-patterns.md` § Strength session screen, and § Guided strength session's sticky rule corrected. Constant
`navReservePx` (`lib/ui/navReserve.ts`). Checks `strengthScreens.markup.test.ts`, `strengthGuided.markup.test.ts`,
`sessionScreenV2.test.ts`.

## Not settled

Nobody has seen it on a phone. The run screen's own bar also pins 16 pt above the nav with no ground beneath it
(`RUN-ACTIONBAR-GROUND-01`, filed).
