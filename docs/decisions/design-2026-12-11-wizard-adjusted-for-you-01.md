# Design Board — `WIZARD-ADJUSTED-FOR-YOU-01` (where the "because of you" lines sit)

**Date:** 2026-12-11 · **Trigger:** new runner-facing content on the plan preview (hard: a new element on a reveal surface) · **Tier:** FREE (engine output)

**Change:** place the lines the Coaching Board allowed today (one per adjustment the engine stamps when it fires: masters recovery cadence, §21 hills removed, §2 weekly cap bound, §9 Am. 3 long-run cap bound).

## Settled-ground scan
- `WIZARD-ANSWERS-READBACK-01` (2026-12-07): one closed disclosure on the preview, value-led rows, a skipped row carries its consequence (`skipNote`). **The consequence slot already exists on the row.**
- `NOTE-SURFACE-INERT-01` (2026-11-09): "Why this plan" is capped at 3 notes; a new note is shown only by pushing another out, 1:1 (Your peak +324, Coming back −308).
- `PLAN_RATIONALE_MAX_WORDS` 180 / `MAX_NOTES` 3 (§18): 75.9% of plans already carry 2+ notes.
- § 6p: the reveal takes zero input; no new swipe or step.

## Evidence
- Production, 2026-12-11, service-role read of `plans.plan_json.meta`: **22 of 47 live plans** are injured (`injury_history`, 17: knee 6, plantar 5, hip 5, achilles 3, shin 3, back 2) or 45+ (10).
- Coaching measurement (same day): knee/shin/Achilles and age 50 change 72–87% of plans; the reveal names it in 0%.
- The preview already renders six cards (runway, first run, scale, charity, difficulty, confidence) plus the readback.
- Not measured: anything on a device.

## Seats
🧭 **Zhuo.** The line explains an answer, so it belongs next to the answer. Success condition: an injured or 45+ runner can see what their answer changed without opening anything.
✋ **Silvanto.** No seventh card. The row already has a muted second line for a skipped answer; use that slot, `--mute`, same type. No new token.
🎓 **Sierra.** Tied to the answer it teaches cause and effect: "I said knee, so no hills." In a list of notes it reads as the app's reasoning, not theirs.
📱 **Wroblewski.** Zero new input. Inside a closed disclosure most runners never see it, so the closed line must carry it.
🎪 **Collins.** Runna shows it as a visible badge. A disclosure is quiet because it is safe. Wanted a visible "Adjusted for you" card. **Lost**: a card duplicates the row and the preview is already six cards deep; the closed line gives him visibility.

## Ruling — SHIP WITH AMENDMENT (ruled, not built)
1. **Each line sits on the answer row it comes from** in "Built from your answers" (`Injuries`, `Born`), as the row's second line, the slot `skipNote` uses. Hip and any unstamped effect: value only.
2. **The closed summary names it** when at least one line exists, one clause, e.g. *"· adjusted for your knee"*. Absent otherwise. Words delegated to build (founder: *"You decide what's best for the runner"*).
3. 🔴 **DON'T SHIP** into "Why this plan": it displaces a constraint note 1:1 (`NOTE-SURFACE-INERT-01`).
4. 🔴 **DON'T SHIP** a new reveal card (Collins lost, recorded).
5. A §9 Am. 3 long-run cap already stated as a note is not repeated on the row (coaching rule 4).

## Artifacts owed at build
1. Pattern: `ui-patterns.md` § Answers readback, the row's second line carries a skip OR an adjustment.
2. Constant: none new; a row field beside `skipNote`.
3. Check: `answersReadback.markup.test.ts` arm: a stamped adjustment renders on its row and in the closed line; no stamp, no line; falsified by rendering from the input instead of the stamp.

⛔ Veto: none. ⚠️ Does not settle the Plan screen after the reveal (the readback lives only on the preview). Not seen on a device.
