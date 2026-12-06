// FREE — infrastructure. B5-NOTE-TRUTH-REENTRY-WORDING-01, 2026-12-06.
// The re-entry note's founder-approved opener. Every variant in buildPlan starts with it; `reconcilePlanNotes` cuts the
// note to it alone where the rest is false; the "Why this plan" renderer reads it. One string, three readers, no imports,
// so the planner (L3) and the browser renderer can both reach it.
export const REENTRY_OPENER = 'No all-out intervals this block.'
/** The returning variant's own first clause, kept where the rest of that variant is cut. */
export const REENTRY_RETURNING_CAUSE = 'You are coming back.'
