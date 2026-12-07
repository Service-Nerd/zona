// The week-level lines a runner reads on the Plan screen's week card and on Today. Copy only, no imports, so a client
// component and the engine read the same string. Words: founder approvals, `docs/decisions/founder-2026-11-20-copy-approvals.md`.
// No em dash; no `%`; a week line never says "In week N" (it sits on that week).

/** §32 Am. 1 — the tune-up offer. The engine stamps it and the week card renders THIS constant whenever the week carries
 *  a callout, so a plan stored with the retired "parkrun PB … not a race effort" sentence shows the approved words. */
export const TUNE_UP_LINE = 'Optional: a parkrun this week. Run it as a check, not a race.'

/** PLAN-NOTE-HEAVIER-WEEK-PLACEMENT-01 — the week card's line, by that week's scope (`non_long` names the injury history,
 *  the Coaching Board's binding condition). Its action half is `loadResidualNote.ts`'s own sentence. */
export const HEAVIER_WEEK_LINE = {
  week: 'This week rises more than we normally allow. Keep the easy days easy, and move the long run rather than shorten it if the week goes badly.',
  non_long: 'This week rises more than your injury history would normally allow. Keep the easy days easy, and move the long run rather than shorten it if the week goes badly.',
} as const

/** The paid coach line on Today while a stamped week is current (founder, 2026-12-07: "keep the coach line"). The draft
 *  said "Keep today easy", which is false on the week's quality day, so it carries the week card's own action half. */
export const HEAVIER_WEEK_COACH_LINE = {
  week: 'Bigger week than usual. Keep the easy days easy, and if the week goes badly, move the long run rather than shorten it.',
  non_long: 'Bigger week than your injury history would normally allow. Keep the easy days easy, and if the week goes badly, move the long run rather than shorten it.',
} as const

/** The muted calendar suffix and Today's eyebrow label. One vocabulary (Design Board 2026-11-20); the short form on
 *  the week headers fits wherever `· deload` fits (founder, 2026-12-07: "Use heavier"). */
export const HEAVIER_SUFFIX = 'heavier'
export const HEAVIER_WEEK_LABEL = 'Heavier week'
/** The plan tile's label when more than one week is stamped: its sentence names no week. */
export const HEAVIER_WEEKS_LABEL = 'Heavier weeks'
