// FREE — infrastructure. ADR-027 B5 (ADR027-B5-NOTE-TRUTH-GATE), 2026-12-05.
//
// THE FALSE NOTES THE ENGINE SHIPS TODAY, COUNTED ON THE GOLDEN CORPUS. B5's exit is *"note truth
// 100% on the golden corpus"*; this file is the distance to it. `noteTruth.test.ts` requires each
// count to EQUAL what the corpus produces: a rise fails (a new false note), and so does a fall,
// so progress is recorded here with its reason rather than passing unseen.
//
// 📐 Measured 2026-12-05: golden corpus at its defaults (1,156 rows), product path, at each row's
// own tier, `NODE_ENV=production`, clock pinned to `GOLDEN_AS_OF`.
//
// The fixes are tracked as one item, `B5-NOTE-TRUTH-01`. A class whose fix needs new wording is the
// founder's (brand voice); a class whose note is stamped when its condition is false is a defect
// fix restoring intent and needs no board.

/** Predicate id → plans on the golden corpus where it fires. An id absent here must fire 0 times. */
// 2026-12-05 (B5-NOTE-TRUTH-BOARD-01): TUNE-UP-BESIDE-TT 46 → 0 (§32 Am. 2, the callout moves off a trial's
// neighbour or goes); ZONE-LABEL-NO-ZONES 1 → 0 (§14 Am., no max means no zone in the label either);
// WALK-BREAKS-ABOVE-BAR 14 → retired (§80 sanctions walk breaks on every finish-goal plan, the only plans with the note).
// 2026-12-05 (B5-NOTE-TRUTH-BOARD-01, founder wording): TAPER-UNDECLARED 16 → 0 (a taper held at the peak says so
// instead of "Volume drops"; the predicate now reads session notes, where the taper's own note lives) and
// RETURNING-WRONG-CAUSE 2 → 0 (week 1 held by the longest recent run says that, not "coming back from a break").
// 📐 EMPTY: 663 of 663 golden plans carry no false note.
export const NOTE_TRUTH_DEBT: Readonly<Record<string, number>> = {}
