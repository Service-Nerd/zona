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
// 📐 663 of 663 golden plans clean, then code review widened `NT-TAPER-UNDECLARED` to judge each taper week's CARD:
// a theme is a claim about one week. 0 → 6 golden plans (HM, marathon, 50K ×2, 100K ×2) whose first taper week
// holds at the peak and whose card says "Volume drops"; the taper drops only in a later week, so the founder's
// held-taper sentence ("…until race week, then drops") is false for them too. Wording is with the founder
// (`TAPER-FIRST-WEEK-HOLDS-01`); the prescription question is `TAPER-HELD-AT-PEAK-01`.
// Then the founder's sentence for that week ("…for now, then drops before race day"), 2026-12-05: 6 → 0.
// B5-NOTE-TRUTH-01 (2026-12-06): the re-entry note says "No interval or hill sessions this block" and 172 of its 188
// golden plans carry a session the runner reads as one ("Cruise intervals", "CV intervals", "5K-pace reps", "1600m
// repeats", "hill strides"). The engine means no VO2max work. Founder wording, 2026-12-06: "No all-out intervals
// this block." Measured on all 188 carriers: every named session is a threshold or race-pace row, none VO2max. 172 → 0.
export const NOTE_TRUTH_DEBT: Readonly<Record<string, number>> = {}
