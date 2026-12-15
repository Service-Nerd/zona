// WIZARD-LEVEL-SUBTITLE-DOUBLED-01 — the "Where are you right now?" step printed two subtitles that said the same
// thing: the step's own ("Based on what you told us. Overrule it if we've got it wrong.") and the picker's
// ("Based on your volume and history. Change it if we've read you wrong."). Founder, on a device, 2026-12-15.
// The step subtitle stays. The picker adds a line ONLY when it says something the subtitle cannot: the runner
// has the miles in their legs but not this month.

export const LEVEL_RETURNING_LINE =
  "You've got the miles in your legs, just not this month. That's not beginner, that's coming back."

/** The extra line above the level cards, or null when the step subtitle already says it. */
export function levelWhyLine(isReturning: boolean): string | null {
  return isReturning ? LEVEL_RETURNING_LINE : null
}
