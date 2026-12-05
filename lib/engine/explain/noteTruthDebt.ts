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
export const NOTE_TRUTH_DEBT: Readonly<Record<string, number>> = {
  'NT-TUNE-UP-BESIDE-TT': 46,
  'NT-TAPER-UNDECLARED': 16,
  'NT-WALK-BREAKS-ABOVE-BAR': 14,
  'NT-RETURNING-WRONG-CAUSE': 2,
  'NT-ZONE-LABEL-NO-ZONES': 1,
}
