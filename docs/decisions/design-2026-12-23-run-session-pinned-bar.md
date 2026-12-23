# Design Board: the run session's pinned bar (2026-12-23, RUN-ACTIONBAR-GROUND-01)

**Trigger:** filed by STRENGTH-SESSION-V2-01; founder saw now-and-proposed pictures and said *yes*. Hard: a new shared component
(`PinnedActions`). **Tier:** unchanged.

## Settled-ground scan

- **STRENGTH-SESSION-V2-01:** the bar sits on the nav, one row, Skip ends the page. Extended to the run.
- **SESSION-SCREEN-CHROME-01:** the bar holds controls, never a card. Kept. Its *"the unrun bar is already two rows"* no longer holds.
- **SESSION-ACTIONS-01 / LINK-HIERARCHY-01:** the two buttons were `compact` because `regular` wrapped two labels in one row. One
  button now spans the bar, so it takes the regular size a lone action takes (CTA-COMPACT-SCOPE-01).
- **LOG-ONE-INTENTION-01, ICON-ACTION-ROUTE-01, SESSION-ACTIONBAR-PIN-01:** kept.
- **GHOST-AFFORDANCE-01:** no full-width ghost. Skip is `quiet`, as on strength.
- Token layer: no new token.

## Evidence

The real components in the app's own scroller with a stand-in nav (top at 738), 402 × 820. Not a phone.

| Screen | Before | After |
|---|---|---|
| Run, to do | bar 590 to 722 (132pt); session visible for 16pt above the nav and again below it | 658 to 722 (64pt), ground to the foot |
| Run, logged, details open | 636 to 722, same gap | 657 to 722 |
| Adjust your plan, a change pending | bar ended at 640: **98pt** above the nav | ends at 722 |
| Guided strength session | the nav is hidden there and 104pt was still reserved for it (from the code, not measured before) | bar ends at 820, the foot |

## The seats

🧭 **Zhuo.** A defect with one owner missing. Success: nothing readable under the buttons, on any screen that pins them.

✋ **Silvanto.** The bar leaves the card, so it belongs to the screen, not to the session's paper. One line over the strip, not two.

🎓 **Sierra.** Skip at the end means they read the session before deciding against it. I like that. No nudge in the words.

📱 **Wroblewski.** It costs a scroll to skip, on a page about 1.7 screens long. Fair for the rarer act. Watch that skips do not turn
into silence: an unlogged session tells us less than a skipped one.

🎪 **Collins.** No objection from this seat.

## Recorded disagreement

None. **Wroblewski's condition to reopen:** skipped sessions fall while unlogged ones rise.

## Ruling: SHIP

1. `PinnedActions` is the one pinned bar for a full screen with a nav: run session, strength session, *Adjust your plan*.
2. Run, to do: *Log this run* alone in the bar; *Skip this session* ends the page. Logged: the strip. Skipped: *Update log*.
3. A session that cannot be logged yet says so in a line at the end of the page. A sentence is not a control.
4. A screen with no nav reserves nothing for one.

⛔ **Veto:** none. **Routing:** none.

## Artifacts

Pattern: `ui-patterns.md` § *A primary action is STICKY*. Constant: `navReservePx`. Check: `components/shared/pinnedActions.markup.test.ts`.

## Not settled

Nobody has seen it on a phone. A work step that carries an instruction shows a dot and no name beside it (§21b Am. 2, deliberate); it
now looks like something missing, because a later ruling moved the instruction to the third line. Filed as `STEP-ROLE-BLANK-01`.
