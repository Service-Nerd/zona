# Design Board — `VOLUME-SHORTFALL-NOTE-SILENT-01` (the difficulty card points at a note the runner cannot see)

**Date:** 2026-12-11 · **Trigger:** content of an existing reveal card · **Tier:** FREE

**Change:** the plan preview's difficulty card says *"The shortfall note says which part, and what would lift it."* The card now shows that note itself, under its first sentence, instead of pointing at it.

## The first ruling was wrong, and code review found it
The first sitting ruled to lift the cited note past the Plan screen's 3-note cap (5 of 1,616 citing plans had it cut). **The difficulty card is only on the plan preview, and the preview renders no rationale notes at all**, so on the screen where the runner reads the pointer, the note was never there, on **every** citing plan. The Plan screen shows no difficulty card, so the lift fixed a screen where nothing points at the note. Vacated the same day, before shipping.

## Settled-ground scan
- `NOTE-SURFACE-INERT-01`: the rationale ranking and its 3-note cap. **Untouched**: this changes no rank.
- The difficulty card (§44 / §31): demand on the timeline, `--warn` rail, not a verdict.

## Evidence (cohortGrid every 7th input, 5,678 plans)
- **1,616 plans** carry the citing sentence; **0** cite a note the plan does not carry; the cited note is a peak, volume, long-run or maintenance note (Plan-screen rank order, one cause one tile).
- Production: 6 of 47 stored plans carry the sentence. The card shows only on a freshly generated plan's preview, so stored plans never show it again.
- After the build: **every** citing plan shows its reason on the card, **1,380 one note, 236 two** (volume and long run both raised it), **0 none**. Longest: **180 words** of cited text. That is long for a card; accepted because the alternative is a pointer to nothing, and recorded so a later sitting can shorten the notes rather than re-hide them.
- Code review, second pass: only the notes that RAISE the sentence are shown (long run, volume, peak), with `Maintenance` only where it stands in for the volume note; a Maintenance note must never hide a long-run gap. And the pointer never renders on the preview even if nothing resolves.
- Not measured: anything on a device; the card's height on a 320px screen.

## Seats
🧭 **Zhuo.** A pointer to something not on the screen is a broken promise. Say the thing.
✋ **Silvanto.** Same card, same type, same `--ink-2`. The pointer sentence goes, the note takes its place. No new element.
🎓 **Sierra.** "This plan peaks at 40km, below the 70km you run now" is the one sentence the runner most needs before accepting.
📱 **Wroblewski.** Longer card. Acceptable: it replaces a sentence that sent the runner looking for nothing.
🎪 **Collins.** Silent.

## Ruling — SHIP (amended)
1. When `difficulty_note` is `DIFFICULTY_SHORTFALL_NOTE`, the card shows `DIFFICULTY_SHORTFALL_LEAD` and then the cited note (`citedShortfallNotes`, the Plan screen's rank, uncapped, in the runner's units).
2. The engine's sentence is unchanged (parity identical); the card decides by identity with the shared constant, never by matching a message.
3. 🔴 The cap lift is not shipped.

Artifacts: pattern (`ui-patterns.md` § difficulty card); constant (`DIFFICULTY_SHORTFALL_LEAD`, `DIFFICULTY_SHORTFALL_NOTE`, `SHORTFALL_NOTE_LABELS`, `lib/plan/difficultyNotes.ts`); check (`lib/plan/difficultyShortfallCited.test.ts`, falsified by rendering the raw note and by looking the cited note up through the capped list). Veto: none.
