# Design Board — POSTRUN-CHROME-01: the logged post-run screen, its space, Kit's card, and the mark

**Date:** 2026-12-12 · **Input:** founder screenshot of a logged easy run (W8 Thu), *"The kit card looks odd and it looks like we have a lot of empty space. Also should we put the concentric circle water marks here also."* · **Trigger:** soft, qualifies (visible layout) · **Tier:** FREE screen, PAID read

## Settled ground
- `SESSION-LOGGED-HERO-01` (2026-10-22): post-run order is How did it feel → card → Kit; the card is the only zone signal; `RunFeedbackCard` keeps the score chip and Kit. **Stands.**
- Score kept as a demoted chip (founder, 2026-10-07; Collins lost). **Stands.** Only its row is in question.
- Share as a lone circle under the card, one rule on four surfaces; inside the card forbidden (SAVE-IMG-01), top-right not taken (2026-10-31). **Stands.** Only the gaps are in question.
- `SESSION-SCREEN-V2-01` (2026-12-10): mark + wash behind the session header, tokens `--session-wash-pct` / `--session-mark-opacity`, text on it `--ink-2` or darker (`--mute` fails over any tint). Owner: `SessionHeaderWash`. **Extended, not reversed.**
- AIMark provenance: rule-engine copy never sits inside the AI-marked card. **Constrains option 1.**

## Evidence (the real `PostRunScreen`, 375×812, DOM-measured, paid, RPE set, analysis with a 2-of-3 drift context)
- Page 1,357pt tall. Card 347–683.
- **Share row costs 92pt for one 44pt button** (24 above, 44, 24 below).
- **Amber verdict box 99pt, of which the score chip's row is 44pt** (the chip's tap floor sets the row height) holding an 11px "43/100" at the right edge; the left of that row is empty. The box's only other content is one 18pt line. That is the "odd" look: with the zone row moved to the card (POSTRUN-ZONE-TWICE-01) the box lost its body and kept its frame.
- Kit card 150pt, 24pt below the amber box: two boxes, two backgrounds, for one read.
- Header eyebrow and subtitle are `--mute`; the screen has no wash or mark.
- Not measured: on a device; the founder's screenshot also showed "Easy run" in the header against "shakeout" in Kit's read (`SESSION-LABEL-AGREE-01`, filed, Coaching Board first).

## Seats
- **Zhuo (chair):** Two findings are real and measured: a 44pt row that holds 11px of text, and 92pt spent on one button. The watermark is a separate question with a ruling to extend.
- **Silvanto:** The amber box is a frame left behind by a move. Put the chip on the line it qualifies, right-aligned on the baseline, with its 44pt target kept by hit area, not row height. Over a wash the eyebrow and subtitle move to `--ink-2`; no veto, the hues are tokens.
- **Sierra:** The line in that box (*"2 of your last 3 easy runs above the ceiling"*) is the most useful sentence on the screen; it should not look like an afterthought under a floating grade.
- **Wroblewski:** Share gaps to 8pt each: 92 → 60pt, no rule moved. The chip stays tappable at 44pt.
- **Collins:** Merge the amber line into Kit's card: one card, one read. And yes to the mark: the session's identity should follow the runner from the session into its result. *(Merge LOST: the line is rule-engine output and Kit's card carries the AIMark; mixing them breaks provenance. Recorded.)*

## Ruling: SHIP WITH AMENDMENT
1. **`RunFeedbackCard` verdict box, zone signal hidden:** the score chip sits inline at the end of the drift line (one row), keeping a 44pt hit area by padding/negative margin, not row height. With no drift line the chip sits alone on the page, as today. Box height target: ≤ 60pt for one line.
2. **Share row gaps:** 8pt above and below (`--space-2`), circle unchanged. Applies to all four share surfaces only where they use this row; post-run first.
3. **Mark + wash on the post-run header:** reuse `SessionHeaderWash` in the session hue and `pinned-chrome--over-wash`, exactly as the session screen. Eyebrow and subtitle move to `--ink-2`.
4. **Kit's card anatomy is not changed** by this sitting (it is the shared byline across Coach and Today).
5. Artifacts: pattern (ui-patterns, post-run), no new token (existing wash/mark tokens, `--space-2`), checks: chip shares the line's row; share gaps; post-run mounts `SessionHeaderWash`; header text not `--mute` over the wash. Each falsified at build. Mockup at 375 shown to the founder before commit.

**Veto:** none. **Routing:** copy *"Easy run done. Next one when you're ready."* under an over-the-ceiling line is the founder's (voice); the label mismatch is the Coaching Board's (`SESSION-LABEL-AGREE-01`). **Not settled:** device feel; whether the big in-zone % should give way to the above-ceiling minutes on an over run (card is the share artefact; separate sitting).
