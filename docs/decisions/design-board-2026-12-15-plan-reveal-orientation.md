# Design Board — PLAN-REVEAL-ORIENTATION-01 (2026-12-15)

**Trigger:** founder's device screenshots of the plan reveal (`GeneratePlanScreen` preview step) and
`OrientationScreen`; mockup `mockups-2026-12-15-plan-reveal-and-orientation.html`. Soft trigger that qualifies
(visible layout change on two screens). **Tier:** FREE (both screens), with the paid confidence/coach copy inside.
**Change:** one card anatomy across both screens, each fact stated once, and a clear job per card.

## Settled-ground scan

| Row | Touched how |
|---|---|
| `FIRSTRUN-MOMENTS-01b` (SLT, Wood funds it) | The proposal moved `FirstRunCard` to Orientation. **That reverses an SLT placement**: the first run belongs at the reveal, before the wall of weeks. **Amended: it stays; Orientation's own first-session card goes instead.** |
| `FIRSTRUN-MOMENTS-01d/01e` (Hutchinson: derive live) | The "about N km, the race is 42 of them" framing is kept; only the second number goes. Live derivation unchanged. |
| `P-06(c)` hero metrics | The total leaves the hero and lives once, in 01d's sentence. Priced: the figure is not lost, it moves. |
| `DESIGN-REVEAL-SHAPE-01` | Kept: the arc stays on the reveal, now inside the plan card. |
| `WIZARD-ANSWERS-READBACK-01` | Kept, and exempt from the eyebrow rule: it is a control, not content. |
| `BACK-ARROW-FLOAT-02` (founder) | Untouched. |
| Activation release 3 (FreeRunRead example, one card, re-check scroll at 375px) | Kept; Wroblewski's condition re-applied. |
| ui-patterns § voice anchor ("Single screen only (Today)"; "never hardcoded") | **Orientation breaks both**: `BRAND.voiceAnchor` under the wordmark, plus a hardcoded "Hold the zone" eyebrow (`OrientationScreen.tsx:147`). |

## Evidence (code + device screenshots; nothing rendered on a device by the board)

Answers to First up gap ~3px (readback is the top block's last child with no margin; `FirstRunCard` opens the scrolling
block with only `marginBottom`). Card margins 16/20/24px, radius 14 vs 18. On one plan: 35 → 64 km stated 3×, 28 km long
run 2×, "4 days" 4×, 765 km vs "About 760km", "17 weeks" under an 18-week panel, three reveal cards with no eyebrow, the
first session on both screens in two formats, 4 of 5 zone descriptions ellipsised at 375px. Confidence badge on the wrong
scale: fixed separately as a defect (`CONFIDENCE-SCALE-01`).

## Seats

- **Zhuo (chair):** "Five decisions, one cause: nobody owns what a card on these screens is for. Rule the anatomy and the
  duplicates mostly go away by themselves. The success condition is countable: every fact once, every gap from one token."
- **Silvanto:** "The reveal is the plan arriving and it reads as a stack of notes. One card for the plan, one for how
  hard it is: now first, then the detail. No palette or type regression here; the red score was the regression and it is
  gone."
- **Sierra:** "The runner leaves the reveal knowing three things: what it is, how hard it is, what they do Tuesday. Keep
  'the race is 42 of them', it makes them capable. Keep the first run where the SLT put it: it is the antidote to the wall."
- **Wroblewski:** "Three paragraphs repeating 64 km is reading the runner has to do to find nothing new. Truncated zone
  descriptions cut off the half that explains the zone: wrap to two lines. Re-measure Orientation's height at 375px."
- **Collins:** "An eyebrow on every card is a label on every box, which is the category's habit, not ours. The job should
  be obvious from the content; label only where it is not."

## Recorded disagreement

Collins against a universal eyebrow rule. Zhuo's resolution: **every content card states its job, by eyebrow or by its
title; controls are exempt.** Collins would move if the built screen reads clearly without the eyebrows on the plan card.

## Veto check

Silvanto: none.

## Ruling: SHIP WITH AMENDMENT (ruled, not built)

1. **One stack owner** on both screens: 16px between cards, 24px before a section, `--radius-lg` on every card.
2. **Reveal:**
   - one *The plan* card: hero metrics (weeks · biggest week · longest run), the arc and its dip line, then 01d's single
     total sentence;
   - `FirstRunCard` directly under it (01b stands);
   - one *How hard this is* card: engine band and note, the score as `8/10` with its label, and the coach intro with
     AIMark beneath. `confidence_risks` are not rendered while `coach_intro` is present, because they restate it;
   - the readback;
   - phases;
   - the race date leads the subtitle.
3. **Orientation:**
   - the hardcoded "Hold the zone" eyebrow is removed (the anchor stays under the wordmark);
   - the goal-race card folds into the subtitle with the countdown;
   - the first-session card is removed (01b owns that moment, and Today shows it next);
   - "That's the whole job." leaves the subtitle;
   - zone descriptions wrap to two lines, never ellipsised.
4. **A rail means something:** session colour on a session, amber on coaching, none otherwise.

**Phase 2 (routed, not part of this ruling):** the coach-intro prompt stops restating numbers already on screen
(`brand.md` voice and the prompt golden cases). Until then the AI paragraph is shown as written.

## Artifacts owed by the build

Pattern (ui-patterns § *Post-generation card anatomy*), constant (one stack-gap owner), markup checks (no ellipsis on zone
rows; one total on the reveal; no `--danger`; no hardcoded voice anchor), each falsified.

## What this does not settle

Device feel; the "17 weeks" wording in the engine's difficulty note (meaning, Coaching Board); whether Collins is right
about the plan card's eyebrow.
