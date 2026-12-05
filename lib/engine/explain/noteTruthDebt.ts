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
  'NT-FITNESS-SIGNAL-INTENSITY-BELOW-BOLD': 208,
  'NT-AT-CEILING-BUT-CUTS': 200,
  'NT-FIRST-SESSION-NOTE-AFTER-W1': 114,
  'NT-NOT-CHASE-WITH-GOAL-PACE': 92,
  'NT-HOLDS-BUT-CUTS': 87,
  'NT-PACE-NOTES-CONTRADICT': 64,
  'NT-GAINS-FROM-QUALITY-NONE': 46,
  'NT-TUNE-UP-BESIDE-TT': 46,
  'NT-FITNESS-SIGNAL-VOLUME-NOT-CAUTIOUS': 37,
  'NT-FITNESS-SIGNAL-INTENSITY-ABOVE-BOLD': 37,
  'NT-LOPSIDED-UNDECLARED': 45,
  'NT-NO-HARD-SESSIONS-FALSE': 36,
  'NT-FREQUENCY-UNDERSTATES-W1': 25,
  'NT-DIFFICULTY-WEEKS-WRONG': 22,
  'NT-TWO-SHORTFALL-CAUSES': 16,
  'NT-TAPER-UNDECLARED': 16,
  'NT-WALK-BREAKS-ABOVE-BAR': 14,
  'NT-SAYS-NOT-BUILD-BUT-BUILDS': 7,
  'NT-BENCHMARK-NOTE-WITHOUT-BENCHMARK': 6,
  'NT-FITNESS-SIGNAL-RETURN-NO-QUALITY': 5,
  'NT-RETURNING-WRONG-CAUSE': 2,
  'NT-ZONE-LABEL-NO-ZONES': 1,
}
