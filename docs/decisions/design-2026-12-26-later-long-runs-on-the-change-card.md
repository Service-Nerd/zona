# Design Board: a change that reaches later weeks (2026-12-26, EASE-TRIMS-HOLD-BACK-01)

**Trigger:** the Coaching Board ruled (2026-12-25) that some cut long runs hold later ones back too. No reshape changes a later week today. Hard: amends Pattern 10.
**Question:** how does the runner see it before accepting? **Tier:** unchanged (PAID). **Status:** ruled, not built.

## Settled-ground scan

- **Pattern 10:** the coach's words say why, the before and after rows say what, and the rows carry no AI mark. Kept.
- **10a:** reuse this card, no new screen. Kept. **"No popups":** kept.
- **ADR-012 / §69:** small changes apply without asking. Narrowed by ruling 3.
- **ADR-015:** planned distances show in whole units. Ruling 4 is an exception for one case.
- Token layer: no new token.

## Evidence

Prototype on generated plans, not production. 513 cases where the cut makes a later long run too big a step (short long runs, injury skip, second worn-out week).

- Later long runs changed: one in 348, two in 112, three in 43, four in 9; one case did not settle.
- The first run changed is the week after in 407 and two weeks after in 105, so *"next long run"* would often be false.
- 103 of 737 later rows would read the same on both sides once rounded (22km → 22km). In 57 cases every later row would.
- The plan's longest run gets shorter in 52, by up to 8.5%.
- Short long runs are cut by exactly 15%, and the card is only required above 15%, so such a change could apply without asking.
- Rendered at 375 with the real card on Today. One later run, first drawing: a heading over each group added 107px, one undivided list 43px.
- Not measured: a phone, 320px, miles, large text.

## The seats

🧭 **Zhuo.** The problem is consent. Success: before tapping Confirm, the runner can name every run that will change.

✋ **Silvanto.** This week first, later second, one line between them. The first group needs no heading; it is the card they already know. Dates need one column width.

🎓 **Sierra.** Showing the way back up teaches more than the cut does. Say why on the later run as well, because in a fortnight they will have forgotten.

📱 **Wroblewski.** *SUN* and *3 JAN* in one list are two kinds of label, and people will read past it. No expander: a hidden change is not an agreed one. Undo has to put back everything listed.

🎪 **Collins.** I would draw it, five bars dipping and climbing. It is the one thing a competitor's card would not show.

## Recorded disagreement

**Collins against Zhuo and Silvanto,** on drawing the build. Four rows of numbers already say it, and a drawing pushes the session further down. **Collins lost.**
What would reopen it: runners confirming, then being surprised by a later week.

## Ruling: SHIP WITH AMENDMENT

1. Same card. This week's rows are unchanged. Under a line, *Later long run* / *Later long runs*, one dated row for each run, date in a fixed column.
2. Every changed run is listed. No expander, no *"and 2 more"*.
3. **A change that reaches a later week always asks,** whatever its size.
4. A row whose two sides would read the same shows the exact distance instead.
5. Undo puts back every run listed. The Plan checks record uses the same rows.
6. The later run carries one short note saying why it is shorter.

🔴 **DON'T SHIP:** one undivided list; *"next long run"* as a heading; the drawing.
⛔ **Veto:** none. **Routing:** 👤 founder, the words. Mock-up copy only: *"This one comes down to match, and the plan builds back from there."* ·
*"A second heavy week running. This week eases, and the long runs after it build back up more slowly."*

## Artifacts owed at build

Pattern 10 section. No token. Checks: every changed later run has a row; a change to a later week is never applied without asking; no row reads the same on both sides; undo restores all of them.

## Not settled

Whether the card should also say the plan's longest run is now shorter. How it reads on a phone. What undo does if one of the later runs has since changed (`UNDO-ORDER-RUN-STAYS-CUT-01`).
