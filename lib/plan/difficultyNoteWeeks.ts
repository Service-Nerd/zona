// DIFFICULTY-NOTE-WEEKS-01 (Coaching Board, two sittings, + founder's wording, 2026-12-15) — the single owner of the
// demanding-band note's easy-week clause.
//
// The note states §44's count: "15 weeks of training, then race week". Foundation weeks never count toward that
// verdict (§57 Am.), but the runner sees them, so when any are in front the note names them first and its parts sum to
// the reveal's count: "1 easy week, then 15 weeks of training, then race week".
//
// ⚠️ WRITTEN AT COMPOSITION, NEVER AT GENERATION. Composition is the only place foundation weeks are added (ADR-020),
// and its callers do not all generate on the same `today` they compose on (stored-plan regeneration generates on the
// plan start and composes on the stored foundation's first date). A clause written at generation disagreed with the
// plan on those paths (code review). Idempotent: an existing clause is replaced, so composing a stored plan again
// cannot stack two.
const WEEKS_NOTE = /^((?:Very demanding|Demanding): )(?:\d+ easy weeks?, then )?(\d+ weeks of training, then race week\.)/

/** The note with `easyWeeks` named in front (none when 0). A note of any other shape is returned unchanged. */
export function withEasyWeeks(note: string | undefined, easyWeeks: number): string | undefined {
  if (!note) return note
  const clause = easyWeeks > 0 ? `${easyWeeks} easy week${easyWeeks === 1 ? '' : 's'}, then ` : ''
  return note.replace(WEEKS_NOTE, (_m, lead: string, rest: string) => `${lead}${clause}${rest}`)
}
